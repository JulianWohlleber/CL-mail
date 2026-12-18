import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { perf } from '../perf/perf-log'
import Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import { MAX_BODY_PREVIEW_LENGTH } from '@shared/constants'

interface ImapConfig {
  host: string
  port: number
  secure: boolean
  auth: { user: string; pass: string }
}

export class ImapClient {
  private db: Database.Database
  private accountId: string
  private config: ImapConfig
  private client: ImapFlow | null = null
  private connected = false
  // Per-folder timestamp of the last full flag/removal reconcile. Lets us skip
  // the expensive whole-folder '1:*' scan on cycles where nothing changed —
  // the scan is what periodically stalled the (synchronous) main process and
  // made keyboard navigation hang.
  private lastReconcile = new Map<string, number>()
  // A SECOND connection dedicated to user-initiated writes (moves, flag changes).
  // Keeping writes off the sync/idle connection means an archive never waits for
  // a long fetch's mailbox lock, and never breaks the INBOX IDLE that powers
  // near-live delivery.
  private writeClient: ImapFlow | null = null
  private writeConnected = false
  // In-flight write connect, so concurrent first-writes share ONE connection
  // instead of each opening (and leaking all-but-one) a socket.
  private writeConnecting: Promise<ImapFlow> | null = null
  // Set by the SyncManager: invoked when the server pushes new mail during IDLE,
  // so we can sync immediately instead of waiting for the next poll.
  onNewMail: (() => void) | null = null

  constructor(db: Database.Database, accountId: string, config: ImapConfig) {
    this.db = db
    this.accountId = accountId
    this.config = config
  }

  /**
   * Build a fresh ImapFlow with this account's config. Shared by the sync/idle
   * connection and the dedicated write connection so their settings never drift.
   */
  private buildImapFlow(label: string): ImapFlow {
    return new ImapFlow({
      host: this.config.host,
      port: this.config.port,
      secure: this.config.port === 993,
      auth: this.config.auth,
      logger: {
        debug: () => {},
        info: () => {},
        warn: (msg: any) => console.warn(`[IMAP${label}]`, msg?.msg || msg),
        error: (msg: any) => console.error(`[IMAP${label}]`, msg?.msg || msg)
      },
      tls: {
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2'
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000
    } as any)
  }

  async connect(): Promise<void> {
    if (this.connected && this.client) return

    // Clean up any stale READ client (leave the write connection alone).
    this.teardownRead()

    this.client = this.buildImapFlow('')

    // Listen for connection close to update state
    this.client.on('close', () => {
      this.connected = false
    })
    this.client.on('error', (err: Error) => {
      console.warn('[IMAP] Connection error:', err.message)
      this.connected = false
    })
    // Near-live delivery: while we idle on INBOX between syncs, the server sends
    // an untagged EXISTS when new mail arrives and ImapFlow emits 'exists'. Nudge
    // the SyncManager to sync NOW instead of waiting up to a full poll interval.
    this.client.on('exists', () => {
      try { this.onNewMail?.() } catch { /* ignore */ }
    })

    await this.client.connect()
    this.connected = true
  }

  /**
   * Lazily connect the dedicated write connection (moves / flag changes). Kept
   * separate from the sync/idle connection so a user action never queues behind
   * a long sync fetch and never interrupts INBOX IDLE.
   */
  private async ensureWriteClient(): Promise<ImapFlow> {
    if (this.writeClient && this.writeConnected) return this.writeClient
    // Share a single in-flight connect between concurrent callers.
    if (this.writeConnecting) return this.writeConnecting
    this.writeConnecting = (async () => {
      this.teardownWrite()
      const wc = this.buildImapFlow(' write')
      // Identity-scoped handlers: an orphaned/older client's 'close' must NOT
      // flip the live connection's flag.
      wc.on('close', () => { if (this.writeClient === wc) this.writeConnected = false })
      wc.on('error', (err: Error) => {
        console.warn('[IMAP write] Connection error:', err.message)
        if (this.writeClient === wc) this.writeConnected = false
      })
      await wc.connect()
      this.writeClient = wc
      this.writeConnected = true
      return wc
    })().finally(() => { this.writeConnecting = null })
    return this.writeConnecting
  }

  /**
   * The connection to use for a write (move/flags): the dedicated write client,
   * or — if a 2nd connection can't be opened (server connection cap) — the
   * sync/idle connection as a fallback, so writes never fail on capped servers.
   */
  private async writeOrSyncClient(): Promise<ImapFlow> {
    try {
      return await this.ensureWriteClient()
    } catch (e) {
      if (!this.client || !this.connected) await this.connect()
      if (!this.client) throw e
      return this.client
    }
  }

  /**
   * Re-select INBOX so ImapFlow enters IDLE on it and emits 'exists' when new
   * mail lands. Called after each sync (which selects other folders and thereby
   * ends the idle). Best-effort — never throws into the sync loop.
   */
  async startIdle(): Promise<void> {
    if (!this.client || !this.connected) return
    try {
      const lock = await this.client.getMailboxLock('INBOX')
      lock.release()
      // Fire IDLE now rather than waiting out ImapFlow's ~15s auto-idle timer.
      // idle() resolves only when IDLE *ends*, so never await it inline; if we're
      // already idling it's a no-op, and the next sync command breaks it.
      void this.client.idle().catch(() => {})
    } catch (err) {
      console.warn('[IMAP] startIdle failed:', (err as Error).message)
    }
  }

  /** Tear down ONLY the read/idle connection (leaves the write connection up).
   *  Used for read-path error/timeout recovery — a sync blip must not kill an
   *  independent, healthy write connection mid-write. */
  teardownRead(): void {
    if (this.client) {
      try {
        this.client.close()
      } catch {
        // ignore — socket may already be dead
      }
      this.client = null
    }
    this.connected = false
  }

  private teardownWrite(): void {
    if (this.writeClient) {
      try {
        this.writeClient.close()
      } catch {
        // ignore
      }
      this.writeClient = null
    }
    this.writeConnected = false
  }

  forceDisconnect(): void {
    this.teardownRead()
    this.teardownWrite()
  }

  async disconnect(): Promise<void> {
    if (this.client && this.connected) {
      try {
        await this.client.logout()
      } catch {
        // ignore
      }
    }
    if (this.writeClient && this.writeConnected) {
      try {
        await this.writeClient.logout()
      } catch {
        // ignore
      }
    }
    this.client = null
    this.connected = false
    this.writeClient = null
    this.writeConnected = false
  }

  /**
   * Create a new IMAP mailbox/folder and insert a corresponding row into the local DB.
   * Returns the locally-stored folder id (`${accountId}:${path}`).
   */
  async createFolder(name: string): Promise<{ id: string; path: string; name: string }> {
    if (!this.client || !this.connected) {
      await this.connect()
    }
    if (!this.client) throw new Error('Not connected')

    const trimmed = name.trim()
    if (!trimmed) throw new Error('Folder name cannot be empty')

    // Try to create — server returns an error if it already exists
    try {
      await this.client.mailboxCreate(trimmed)
    } catch (err) {
      const msg = (err as Error).message || ''
      // "ALREADYEXISTS" is fine — fall through and reuse the existing folder
      if (!/already.?exists/i.test(msg)) {
        throw err
      }
    }

    const folderId = `${this.accountId}:${trimmed}`
    this.db.prepare(`
      INSERT INTO folders (id, account_id, name, role, imap_path)
      VALUES (?, ?, ?, 'custom', ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name
    `).run(folderId, this.accountId, trimmed, trimmed)

    return { id: folderId, path: trimmed, name: trimmed }
  }

  /**
   * Move a message on the IMAP server from one mailbox to another by UID.
   * The server is the source of truth — once this succeeds we don't need to
   * worry about the next sync re-pulling the message into the old folder.
   */
  /** APPEND a raw RFC822 message to a folder (e.g. save a sent mail to Sent).
   *  Uses the write connection so it never contends with the sync/idle one. */
  async appendMessage(folderPath: string, raw: Buffer, flags: string[] = ['\\Seen']): Promise<void> {
    const wc = await this.writeOrSyncClient()
    await wc.append(folderPath, raw, flags)
  }

  async moveMessage(uid: number, fromPath: string, toPath: string): Promise<void> {
    if (fromPath === toPath) return
    // Prefer the dedicated write connection so this never waits on a sync's lock.
    // Fall back to the sync connection if a 2nd connection is refused (some
    // servers cap concurrent connections) — restoring the pre-change behavior
    // rather than failing the move (which would lose the row on the next reconcile).
    const wc = await this.writeOrSyncClient()

    let lock
    try {
      lock = await wc.getMailboxLock(fromPath)
    } catch (err) {
      throw new Error(`Could not lock source mailbox "${fromPath}": ${(err as Error).message}`)
    }

    try {
      // imapflow accepts a UID range string or sequence; we use UID mode.
      await wc.messageMove(String(uid), toPath, { uid: true })
    } finally {
      lock.release()
    }
  }

  /**
   * Add or remove IMAP flags (e.g. '\\Seen', '\\Flagged') on messages in a
   * folder, so a local read/star propagates to the server and other devices.
   * `uids` are UIDs in `folderPath`.
   */
  async setFlags(uids: number[], folderPath: string, flags: string[], action: 'add' | 'remove'): Promise<void> {
    if (!uids.length) return
    // Prefer the dedicated write connection (never waits on a sync's lock / IDLE);
    // fall back to the sync connection on connection-capped servers.
    const wc = await this.writeOrSyncClient()

    const lock = await wc.getMailboxLock(folderPath)
    try {
      const range = uids.join(',')
      if (action === 'add') {
        await wc.messageFlagsAdd(range, flags, { uid: true })
      } else {
        await wc.messageFlagsRemove(range, flags, { uid: true })
      }
    } finally {
      lock.release()
    }
  }

  /**
   * Sync every folder. Returns the set of thread ids that actually changed this
   * cycle (new mail, flag change, or removal) so the caller can export just those
   * to the vault instead of rewriting every thread to disk each cycle. Thread
   * aggregates are only recomputed when something changed — a quiet cycle does
   * almost no synchronous work, keeping the main process responsive.
   */
  async syncAllFolders(): Promise<Set<string>> {
    if (!this.client || !this.connected) throw new Error('Not connected')

    const mailboxes = await this.client.list()

    // Sort so inbox is synced LAST — its folder_id takes priority in threads
    const folderPriority: Record<string, number> = { inbox: 99, sent: 50, drafts: 10 }
    const sorted = [...mailboxes].sort((a, b) => {
      const pa = folderPriority[this.detectRole(a)] || 0
      const pb = folderPriority[this.detectRole(b)] || 0
      return pa - pb
    })

    let anyDirty = false
    const touchedThreads = new Set<string>()

    for (const mailbox of sorted) {
      if (!this.connected) break // stop if connection dropped mid-sync

      const role = this.detectRole(mailbox)
      const folderId = `${this.accountId}:${mailbox.path}`

      // Upsert folder
      this.db.prepare(`
        INSERT INTO folders (id, account_id, name, role, imap_path)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = ?, role = ?
      `).run(folderId, this.accountId, mailbox.name, role, mailbox.path, mailbox.name, role)

      try {
        const res = await this.syncFolder(folderId, mailbox.path)
        if (res.dirty) anyDirty = true
        for (const t of res.touched) touchedThreads.add(t)
      } catch (err) {
        const msg = (err as Error).message || ''
        if (msg.includes('EPIPE') || msg.includes('ECONNRESET') || msg.includes('ETIMEDOUT') || msg.includes('closed')) {
          console.warn(`[Sync] Connection lost syncing "${mailbox.path}", stopping cycle`)
          this.connected = false
          break
        }
        console.error(`[Sync] Error syncing "${mailbox.path}":`, msg)
      }
    }

    // Only rebuild the denormalized thread aggregates when something actually
    // changed — skips the correlated-subquery sweep on the common quiet cycle.
    if (anyDirty && touchedThreads.size > 0) {
      try {
        // Synchronous aggregate rebuild — the prime event-loop staller; time it.
        // Scoped to ONLY the threads that changed this cycle (see recomputeThreads).
        perf.time(`recomputeThreads:${this.accountId}`, () =>
          this.recomputeThreads([...touchedThreads])
        )
      } catch (err) {
        console.warn('[Sync] recomputeThreads failed:', (err as Error).message)
      }
    }

    return touchedThreads
  }

  /**
   * Rebuild denormalized `threads` columns (unread/starred/count/date/folder)
   * from the underlying messages, and drop threads that have no messages left.
   * folder_id uses the same inbox>sent>drafts>other priority the sync applies,
   * so a thread stays in the inbox while any of its messages is in the inbox and
   * leaves once they're all archived/moved.
   */
  private recomputeThreads(threadIds: string[]): void {
    if (threadIds.length === 0) return
    // Scope to ONLY the changed threads. The previous version rebuilt EVERY thread
    // in the account (`WHERE account_id = ?`), each with 6 correlated subqueries —
    // on a 10k-message account with a cold 968MB DB that froze the synchronous
    // main process for 30–40s. A cycle typically touches a handful of threads.
    // We pass the ids as a JSON array (json_each) so there's no SQL param limit.
    const idsJson = JSON.stringify(threadIds)

    this.db
      .prepare(
        `DELETE FROM threads
           WHERE account_id = ?
             AND id IN (SELECT value FROM json_each(?))
             AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.thread_id = threads.id)`
      )
      .run(this.accountId, idsJson)

    this.db
      .prepare(
        `UPDATE threads SET
           unread            = COALESCE((SELECT MAX(m.unread)           FROM messages m WHERE m.thread_id = threads.id), 0),
           starred           = COALESCE((SELECT MAX(m.starred)          FROM messages m WHERE m.thread_id = threads.id), 0),
           message_count     = COALESCE((SELECT COUNT(*)                FROM messages m WHERE m.thread_id = threads.id), 0),
           has_attachments   = COALESCE((SELECT MAX(m.has_attachments)  FROM messages m WHERE m.thread_id = threads.id), 0),
           last_message_date = COALESCE((SELECT MAX(m.date)             FROM messages m WHERE m.thread_id = threads.id), last_message_date),
           folder_id = (
             SELECT m.folder_id FROM messages m
             JOIN folders f ON f.id = m.folder_id
             WHERE m.thread_id = threads.id AND m.account_id = threads.account_id
             ORDER BY CASE f.role WHEN 'inbox' THEN 4 WHEN 'sent' THEN 3 WHEN 'drafts' THEN 2 ELSE 1 END DESC,
                      m.date DESC
             LIMIT 1
           )
         WHERE account_id = ? AND id IN (SELECT value FROM json_each(?))`
      )
      .run(this.accountId, idsJson)
  }

  private async syncFolder(folderId: string, imapPath: string): Promise<{ dirty: boolean; touched: string[] }> {
    const empty = { dirty: false, touched: [] as string[] }
    if (!this.client || !this.connected) return empty

    let lock
    try {
      lock = await this.client.getMailboxLock(imapPath)
    } catch (err) {
      console.warn(`[Sync] Could not lock "${imapPath}":`, (err as Error).message)
      return empty
    }

    let dirty = false
    const touched: string[] = []
    try {
      const mailboxStatus = this.client.mailbox
      if (!mailboxStatus?.exists || mailboxStatus.exists === 0) {
        return { dirty, touched }
      }

      // UIDVALIDITY guard: if the server renumbered UIDs (mailbox recreated),
      // every stored UID is meaningless. Purge this folder's local cache and
      // reset the UID watermark so we re-pull from scratch — instead of the
      // reconcile below mass-deleting rows and rewriting flags against
      // mismatched UIDs.
      const serverUidValidity = mailboxStatus.uidValidity != null ? String(mailboxStatus.uidValidity) : null
      const uvRow = this.db
        .prepare('SELECT uidvalidity FROM folders WHERE id = ?')
        .get(folderId) as { uidvalidity: string | number | null } | undefined
      // Coerce to string: the column has INTEGER affinity, so a value we stored
      // as a string reads back as a number — and `number !== string` would make
      // this guard misfire on EVERY sync ("1774618097 → 1774618097"), purging and
      // re-pulling every folder each cycle.
      const storedUidValidity = uvRow?.uidvalidity != null ? String(uvRow.uidvalidity) : null
      if (serverUidValidity && storedUidValidity && storedUidValidity !== serverUidValidity) {
        console.warn(`[Sync] UIDVALIDITY changed for "${imapPath}" (${storedUidValidity} → ${serverUidValidity}) — purging local cache and re-pulling`)
        this.db.prepare('DELETE FROM messages WHERE folder_id = ?').run(folderId)
        this.db.prepare('UPDATE folders SET highestmodseq = NULL WHERE id = ?').run(folderId)
        dirty = true
      }
      if (serverUidValidity && serverUidValidity !== storedUidValidity) {
        this.db.prepare('UPDATE folders SET uidvalidity = ? WHERE id = ?').run(serverUidValidity, folderId)
      }

      const folderRow = this.db
        .prepare('SELECT highestmodseq FROM folders WHERE id = ?')
        .get(folderId) as { highestmodseq: string | null } | undefined

      const lastSyncedUid = folderRow?.highestmodseq ? parseInt(folderRow.highestmodseq, 10) : 0
      const localCount = (this.db.prepare('SELECT COUNT(*) as c FROM messages WHERE folder_id = ?').get(folderId) as any).c
      const searchFrom = (lastSyncedUid && localCount > 0) ? lastSyncedUid + 1 : 1

      const insertMsg = this.db.prepare(`
        INSERT OR IGNORE INTO messages
        (id, account_id, thread_id, folder_id, uid, message_id_header, in_reply_to, refs,
         from_address, from_name, to_list, cc_list, bcc_list,
         subject, snippet, body_html, body_text, date, flags,
         has_attachments, size, unread, starred)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)

      const insertThread = this.db.prepare(`
        INSERT INTO threads (id, account_id, subject, snippet, last_message_date, participants, message_count, unread, starred, has_attachments, folder_id)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          snippet = excluded.snippet,
          last_message_date = MAX(threads.last_message_date, excluded.last_message_date),
          message_count = message_count + 1,
          unread = MAX(threads.unread, excluded.unread),
          starred = MAX(threads.starred, excluded.starred),
          has_attachments = MAX(threads.has_attachments, excluded.has_attachments),
          folder_id = excluded.folder_id
      `)

      const checkExists = this.db.prepare(
        'SELECT 1 FROM messages WHERE folder_id = ? AND uid = ? LIMIT 1'
      )

      let fetchCount = 0
      let highestUid = lastSyncedUid

      try {
        for await (const msg of this.client.fetch(
          { uid: `${searchFrom}:*` },
          {
            uid: true,
            flags: true,
            envelope: true,
            source: true,
            size: true
          }
        )) {
          try {
            if (msg.uid > highestUid) highestUid = msg.uid

            if (checkExists.get(folderId, msg.uid)) continue

            fetchCount++
            const parsed = await simpleParser(msg.source)
            const msgId = randomUUID()
            const threadId = this.resolveThreadId(parsed.messageId, parsed.inReplyTo as string, parsed.references as string[])
            touched.push(threadId)
            dirty = true

            const from = parsed.from?.value?.[0]
            const fromAddress = from?.address || ''
            const fromName = from?.name || fromAddress
            const toList = parsed.to ? (Array.isArray(parsed.to) ? parsed.to.flatMap(t => t.value) : parsed.to.value) : []
            const ccList = parsed.cc ? (Array.isArray(parsed.cc) ? parsed.cc.flatMap(t => t.value) : parsed.cc.value) : []
            const bodyText = parsed.text || ''
            const bodyHtml = parsed.html || ''
            const snippet = bodyText.slice(0, MAX_BODY_PREVIEW_LENGTH).replace(/\s+/g, ' ').trim()
            const flags = Array.from(msg.flags || [])
            const unread = !flags.includes('\\Seen') ? 1 : 0
            const starred = flags.includes('\\Flagged') ? 1 : 0
            // Extract inline calendar parts that mailparser may not include as attachments
            const calendarParts: { content: Buffer; filename: string; contentType: string }[] = []
            if (parsed.icalEvent?.content) {
              calendarParts.push({
                content: Buffer.from(parsed.icalEvent.content, 'utf-8'),
                filename: 'invite.ics',
                contentType: 'text/calendar'
              })
            }

            const hasAttachments = ((parsed.attachments?.length || 0) + calendarParts.length) > 0 ? 1 : 0

            const participants = [{ name: fromName, address: fromAddress }, ...toList]
            insertThread.run(
              threadId, this.accountId,
              parsed.subject || '(No Subject)', snippet,
              parsed.date ? parsed.date.getTime() : Date.now(),
              JSON.stringify(participants), unread, starred, hasAttachments, folderId
            )

            insertMsg.run(
              msgId, this.accountId, threadId, folderId, msg.uid,
              parsed.messageId || '', parsed.inReplyTo || '', JSON.stringify(parsed.references || []),
              fromAddress, fromName,
              JSON.stringify(toList), JSON.stringify(ccList), '[]',
              parsed.subject || '(No Subject)', snippet,
              bodyHtml, bodyText,
              parsed.date ? parsed.date.getTime() : Date.now(),
              JSON.stringify(flags), hasAttachments, msg.size || 0,
              unread, starred
            )

            // Save attachments to disk
            const allAttachments = [
              ...(parsed.attachments || []),
              ...calendarParts
            ]

            if (allAttachments.length) {
              const attachDir = join(app.getPath('userData'), 'attachments', msgId)
              mkdirSync(attachDir, { recursive: true })

              const insertAttach = this.db.prepare(`
                INSERT OR IGNORE INTO attachments (id, message_id, filename, content_type, size, content_id, local_path)
                VALUES (?, ?, ?, ?, ?, ?, ?)
              `)
              for (const att of allAttachments) {
                const attId = randomUUID()
                const safeFilename = (att.filename || 'invite.ics').replace(/[/\\:*?"<>|]/g, '_')
                const localPath = join(attachDir, `${attId}_${safeFilename}`)
                try {
                  writeFileSync(localPath, att.content)
                } catch {
                  // Skip if write fails
                }
                insertAttach.run(
                  attId, msgId,
                  att.filename || 'invite.ics',
                  att.contentType || 'application/octet-stream',
                  (att as any).size || att.content.length || 0,
                  (att as any).contentId || null,
                  localPath
                )
              }
            }
          } catch (msgErr) {
            console.error(`[Sync] Failed to parse UID ${msg.uid}:`, (msgErr as Error).message)
          }
        }
      } catch (fetchErr) {
        const errMsg = (fetchErr as Error).message || String(fetchErr)
        if (!errMsg.includes('Nothing to fetch')) {
          console.warn(`[Sync] Fetch error in "${imapPath}": ${errMsg}`)
        }
      }

      if (highestUid > lastSyncedUid) {
        this.db.prepare('UPDATE folders SET highestmodseq = ? WHERE id = ?').run(String(highestUid), folderId)
      }

      if (fetchCount > 0) {
        console.log(`[Sync] "${imapPath}": synced ${fetchCount} new messages`)
      }

      // Throttle the full reconcile: skip the expensive whole-folder '1:*' scan
      // on cycles where the server's message count matches ours (no add/remove)
      // AND we reconciled this folder recently. Flag changes from other devices
      // are still caught on the periodic (5-min) pass. This keeps quiet cycles
      // off the synchronous main thread so keyboard navigation stays responsive.
      const serverCount = mailboxStatus.exists || 0
      const localCountNow = (this.db
        .prepare('SELECT COUNT(*) AS c FROM messages WHERE folder_id = ?')
        .get(folderId) as { c: number }).c
      const dueForPeriodicReconcile =
        Date.now() - (this.lastReconcile.get(folderId) || 0) > 5 * 60 * 1000
      if (serverCount !== localCountNow || dueForPeriodicReconcile) {
        this.lastReconcile.set(folderId, Date.now())
      // --- Reconcile existing messages against the server -------------------
      // The append loop above only pulls NEW mail. Without this step a message
      // read / starred / moved / deleted on ANOTHER device never updates here:
      // stale unread counts and "ghost" messages left behind after they were
      // archived elsewhere. We fetch the server's current UID set + flags for
      // this folder (cheap — no bodies) and:
      //   (a) update local unread/starred to match the server (authoritative —
      //       local changes are pushed to the server, see mail.ipc markRead/star),
      //   (b) delete local messages whose UID is gone from the server (moved or
      //       expunged on another device).
      try {
        const localRows = this.db
          .prepare('SELECT uid, thread_id, unread, starred FROM messages WHERE folder_id = ?')
          .all(folderId) as { uid: number; thread_id: string; unread: number; starred: number }[]

        if (localRows.length > 0) {
          const localByUid = new Map(localRows.map((r) => [r.uid, r]))
          const serverUids = new Set<number>()
          const updateFlags = this.db.prepare(
            'UPDATE messages SET unread = ?, starred = ?, flags = ? WHERE folder_id = ? AND uid = ?'
          )
          let flagChanges = 0

          for await (const msg of this.client.fetch({ uid: '1:*' }, { uid: true, flags: true })) {
            serverUids.add(msg.uid)
            const local = localByUid.get(msg.uid)
            if (!local) continue // brand-new UID — handled by the append loop
            const flags = Array.from(msg.flags || [])
            const serverSeen = flags.includes('\\Seen')
            const serverFlagged = flags.includes('\\Flagged')
            // Monotonic reconcile: a message becomes read/starred when EITHER the
            // server OR the local DB says so — we never revert a local read/star
            // just because the server hasn't caught up yet (which would flicker a
            // just-read mail back to unread during a sync race or while offline).
            // "mark unread"/"unstar" from another device is intentionally NOT
            // propagated — a rare, low-impact trade for not needing a durable
            // pending-op queue. Local changes ARE pushed to the server (mail.ipc),
            // so cross-device read/star still propagates the normal way.
            const unread = local.unread === 1 && !serverSeen ? 1 : 0
            const starred = local.starred === 1 || serverFlagged ? 1 : 0
            if (unread !== local.unread || starred !== local.starred) {
              updateFlags.run(unread, starred, JSON.stringify(flags), folderId, msg.uid)
              flagChanges++
              touched.push(local.thread_id)
              dirty = true
            }
          }

          const del = this.db.prepare('DELETE FROM messages WHERE folder_id = ? AND uid = ?')
          let removed = 0
          // Only delete when the '1:*' scan returned AT LEAST as many UIDs as the
          // mailbox reports messages. A short set means an incomplete/interrupted
          // scan (seen on very large folders) — deleting on that wipes the folder
          // (it once cut a 4,784-message Archive down to 13). Skip removals this
          // cycle and retry when the scan comes back whole.
          const serverExists = mailboxStatus.exists || 0
          if (serverUids.size > 0 && serverUids.size >= serverExists) {
            for (const row of localRows) {
              if (!serverUids.has(row.uid)) {
                del.run(folderId, row.uid)
                removed++
                touched.push(row.thread_id)
                dirty = true
              }
            }
          } else if (localRows.length > serverUids.size) {
            console.warn(`[Sync] "${imapPath}": skipping removals — scan returned ${serverUids.size}/${serverExists} UIDs (incomplete)`)
          }
          if (flagChanges || removed) {
            console.log(`[Sync] "${imapPath}": reconciled ${flagChanges} flag change(s), removed ${removed} gone from server`)
          }
        }
      } catch (reconErr) {
        console.warn(`[Sync] Reconcile error in "${imapPath}": ${(reconErr as Error).message}`)
      }
      } // end throttled reconcile

      // Update folder counts
      const counts = this.db.prepare(`
        SELECT COUNT(*) as total, COALESCE(SUM(unread), 0) as unread
        FROM messages WHERE folder_id = ?
      `).get(folderId) as { total: number; unread: number }

      this.db.prepare(`
        UPDATE folders SET total_count = ?, unread_count = ? WHERE id = ?
      `).run(counts.total, counts.unread, folderId)

    } finally {
      lock.release()
    }

    return { dirty, touched }
  }

  private resolveThreadId(messageId?: string, inReplyTo?: string, references?: string[]): string {
    // Scope lookups to THIS account: two accounts can legitimately hold the same
    // Message-ID (shared mailing lists, dual-addressed threads). Without the
    // account filter a thread_id would span accounts, and the account-scoped
    // thread recompute/delete could then orphan the other account's messages.
    if (inReplyTo) {
      const existing = this.db
        .prepare('SELECT thread_id FROM messages WHERE message_id_header = ? AND account_id = ? LIMIT 1')
        .get(inReplyTo, this.accountId) as { thread_id: string } | undefined
      if (existing) return existing.thread_id
    }

    if (references?.length) {
      for (const ref of references) {
        const existing = this.db
          .prepare('SELECT thread_id FROM messages WHERE message_id_header = ? AND account_id = ? LIMIT 1')
          .get(ref, this.accountId) as { thread_id: string } | undefined
        if (existing) return existing.thread_id
      }
    }

    return randomUUID()
  }

  private detectRole(mailbox: any): string {
    if (mailbox.specialUse) {
      const use = mailbox.specialUse.replace('\\', '').toLowerCase()
      if (use === 'inbox') return 'inbox'
      if (use === 'sent') return 'sent'
      if (use === 'drafts') return 'drafts'
      if (use === 'trash') return 'trash'
      if (use === 'junk' || use === 'spam') return 'spam'
      if (use === 'archive' || use === 'all') return 'archive'
      if (use === 'flagged') return 'starred'
    }

    const name = mailbox.name.toLowerCase()
    if (name === 'inbox') return 'inbox'
    if (name === 'sent' || name === 'sent mail' || name === 'sent items') return 'sent'
    if (name === 'drafts' || name === 'draft') return 'drafts'
    if (name === 'trash' || name === 'deleted' || name === 'deleted items') return 'trash'
    if (name === 'junk' || name === 'spam') return 'spam'
    if (name === 'archive' || name === 'all mail') return 'archive'

    return 'custom'
  }
}
