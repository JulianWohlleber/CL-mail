import Database from 'better-sqlite3'
import { BrowserWindow } from 'electron'
import { ImapClient } from './imap-client'
import { KeychainService } from '../credentials/keychain'
import { VaultSync } from '../vault/vault-sync'
import { IPC } from '@shared/ipc-channels'
import { SYNC_INTERVAL } from '@shared/constants'
import { perf } from '../perf/perf-log'
import { performance } from 'perf_hooks'

interface AccountRow {
  id: string
  email: string
  imap_host: string
  imap_port: number
  auth_type: string
  tls: number
  enabled: number
}

export class SyncManager {
  private db: Database.Database
  private keychain: KeychainService
  private vaultSync: VaultSync
  private clients: Map<string, ImapClient> = new Map()
  private intervals: Map<string, ReturnType<typeof setInterval>> = new Map()
  private syncing: Set<string> = new Set() // prevent overlapping syncs
  // Debounce IDLE 'exists' pushes so a burst of new-mail notifications triggers
  // one sync, not one per message.
  private newMailDebounce: Map<string, ReturnType<typeof setTimeout>> = new Map()

  constructor(db: Database.Database) {
    this.db = db
    this.keychain = new KeychainService(db)
    this.vaultSync = new VaultSync(db)
  }

  async startAll(): Promise<void> {
    const accounts = this.db
      .prepare('SELECT * FROM accounts WHERE enabled = 1')
      .all() as AccountRow[]

    for (const account of accounts) {
      await this.startAccount(account.id)
    }
  }

  async startAccount(accountId: string): Promise<void> {
    if (this.clients.has(accountId)) {
      await this.stopAccount(accountId)
    }

    const account = this.db
      .prepare('SELECT * FROM accounts WHERE id = ?')
      .get(accountId) as AccountRow | undefined

    if (!account || !account.enabled) return

    try {
      const auth = await this.getAuth(account)
      console.log(`[SyncManager] Starting sync for ${account.email}`)

      const client = new ImapClient(this.db, account.id, {
        host: account.imap_host,
        port: account.imap_port,
        secure: !!account.tls,
        auth
      })

      this.clients.set(accountId, client)

      // Near-live delivery: when the server pushes new mail during INBOX IDLE,
      // sync immediately (debounced) instead of waiting for the next poll.
      client.onNewMail = () => this.onNewMailForAccount(accountId, client)

      // Initial sync
      await this.runSync(accountId, client)

      // Periodic sync — skip if previous cycle still running
      const interval = setInterval(async () => {
        await this.runSync(accountId, client)
      }, SYNC_INTERVAL)

      this.intervals.set(accountId, interval)

      // Update last sync time
      this.db
        .prepare('UPDATE accounts SET last_sync = unixepoch() WHERE id = ?')
        .run(accountId)
    } catch (err) {
      console.error(`[SyncManager] Failed to start ${account.email}:`, (err as Error).message)
      this.emitSyncError(accountId, (err as Error).message)
    }
  }

  private async runSync(accountId: string, client: ImapClient): Promise<void> {
    // Prevent overlapping syncs for the same account
    if (this.syncing.has(accountId)) {
      console.log(`[SyncManager] Skipping sync for ${accountId} — previous sync still running`)
      return
    }

    this.syncing.add(accountId)

    // Timeout: abort sync if it takes longer than 2 minutes. Tear down only the
    // READ connection (not the healthy write connection), and do NOT release the
    // `syncing` guard here — destroying the read socket rejects the in-flight
    // awaits, so this run's own `finally` releases the guard. Releasing it here
    // would admit a second run that this same timeout would then tear down.
    const timeout = setTimeout(() => {
      console.warn(`[SyncManager] Sync timeout for ${accountId}, forcing disconnect`)
      client.teardownRead()
    }, 120_000)

    const cycleStart = performance.now()
    try {
      await client.connect()
      const touched = await client.syncAllFolders()
      this.emitSyncStatus(accountId, 'synced')
      // Cycle timing lets us correlate a stall's timestamp with an in-flight sync
      // even when the stall lands in an un-instrumented slice.
      perf.event('sync-cycle', {
        accountId,
        touched: touched.size,
        ms: Math.round(performance.now() - cycleStart)
      })
      // Export only the threads that CHANGED this cycle to the vault — not a full
      // re-export of every thread (which rewrote thousands of files to disk each
      // 60s cycle per account and was the biggest main-process staller). State-
      // change actions already call refreshVault(threadId); the manual VAULT_SYNC
      // IPC remains the full-reconcile path.
      for (const threadId of touched) {
        try { this.vaultSync.syncThread(threadId) } catch (e) { console.warn('[Vault] Sync error:', (e as Error).message) }
      }
      // Resume IDLE on INBOX so the next new mail is pushed to us within seconds
      // (the sync above selected other folders, ending the previous idle).
      await client.startIdle()
    } catch (err) {
      const msg = (err as Error).message || ''
      console.warn(`[SyncManager] Sync error for ${accountId}: ${msg}`)
      // Tear down ONLY the read/idle connection so the next cycle reconnects
      // fresh — must NOT kill the independent write connection (a transient
      // read-side blip would otherwise abort an in-flight archive mid-command
      // and, with the DB already updated, silently lose the row on reconcile).
      client.teardownRead()
      this.emitSyncError(accountId, msg)
    } finally {
      clearTimeout(timeout)
      this.syncing.delete(accountId)
    }
  }

  /**
   * Handle an IMAP IDLE new-mail push. Debounced so a burst of 'exists' events
   * collapses to a single sync, and a no-op while a sync is already running
   * (runSync self-guards too).
   */
  private onNewMailForAccount(accountId: string, client: ImapClient): void {
    const existing = this.newMailDebounce.get(accountId)
    if (existing) clearTimeout(existing)
    const t = setTimeout(() => {
      this.newMailDebounce.delete(accountId)
      void this.runSync(accountId, client)
    }, 1500)
    this.newMailDebounce.set(accountId, t)
  }

  /**
   * Request an immediate, debounced sync — e.g. right after a move/flag write so
   * local state reconciles with the server (confirming the change, and letting a
   * stuck thread whose stale UID made the move fail self-heal on the re-fetch).
   * Safe no-op if the account isn't running; reuses the 'exists' debounce+guard.
   */
  requestSync(accountId: string): void {
    const client = this.clients.get(accountId)
    if (!client) return
    this.onNewMailForAccount(accountId, client)
  }

  /** Get the IMAP client for an account (or null if it isn't running). */
  getClient(accountId: string): ImapClient | null {
    return this.clients.get(accountId) || null
  }

  async stopAccount(accountId: string): Promise<void> {
    const client = this.clients.get(accountId)
    if (client) {
      client.forceDisconnect()
      this.clients.delete(accountId)
    }

    const interval = this.intervals.get(accountId)
    if (interval) {
      clearInterval(interval)
      this.intervals.delete(accountId)
    }

    const pending = this.newMailDebounce.get(accountId)
    if (pending) {
      clearTimeout(pending)
      this.newMailDebounce.delete(accountId)
    }

    this.syncing.delete(accountId)
  }

  async stopAll(): Promise<void> {
    for (const accountId of this.clients.keys()) {
      await this.stopAccount(accountId)
    }
  }

  private async getAuth(account: AccountRow) {
    const password = this.keychain.retrieve(account.id)

    return {
      user: account.email,
      pass: password || ''
    }
  }

  private emitSyncStatus(accountId: string, status: string): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC.EVENT_SYNC_PROGRESS, { accountId, status })
      }
    }
  }

  private emitSyncError(accountId: string, error: string): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC.EVENT_SYNC_ERROR, { accountId, error })
      }
    }
  }

  private emitNewMail(accountId: string, count: number): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC.EVENT_NEW_MAIL, { accountId, count })
      }
    }
  }
}
