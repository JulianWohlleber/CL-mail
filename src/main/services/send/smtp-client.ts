import nodemailer from 'nodemailer'
import type { Transporter } from 'nodemailer'
import MailComposer from 'nodemailer/lib/mail-composer'
import Database from 'better-sqlite3'

interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  auth: { user: string; pass: string }
}

export interface OutgoingMessage {
  id: string
  accountId: string
  from: string
  to: string[]
  cc?: string[]
  bcc?: string[]
  subject: string
  html: string
  text: string
  inReplyTo?: string
  references?: string[]
  /** RFC822 Message-ID, shared between the sent mail and its Sent-folder copy. */
  messageId?: string
  attachments?: Array<{
    filename: string
    content: Buffer
    contentType: string
  }>
}

/** nodemailer mail options built from an OutgoingMessage — used for both the
 *  actual send and the raw MIME we APPEND to the Sent folder, so they match. */
function toMailOptions(message: OutgoingMessage) {
  return {
    from: message.from,
    to: message.to.join(', '),
    cc: message.cc?.join(', '),
    bcc: message.bcc?.join(', '),
    subject: message.subject,
    html: message.html,
    text: message.text,
    inReplyTo: message.inReplyTo,
    references: message.references?.join(' '),
    messageId: message.messageId,
    attachments: message.attachments?.map((a) => ({
      filename: a.filename,
      content: a.content,
      contentType: a.contentType
    }))
  }
}

/** Build the raw RFC822 bytes of a message (for an IMAP APPEND to Sent). */
export function buildRawMessage(message: OutgoingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    new MailComposer(toMailOptions(message)).compile().build((err, msg) =>
      err ? reject(err) : resolve(msg)
    )
  })
}

export class SmtpClient {
  private transporter: Transporter

  constructor(config: SmtpConfig) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.auth
    })
  }

  async send(message: OutgoingMessage): Promise<{ messageId: string }> {
    const result = await this.transporter.sendMail(toMailOptions(message))
    return { messageId: result.messageId }
  }

  async verify(): Promise<boolean> {
    try {
      await this.transporter.verify()
      return true
    } catch {
      return false
    }
  }
}

// Undo-send outbox queue
export class Outbox {
  private queue: Map<string, { message: OutgoingMessage; timer: ReturnType<typeof setTimeout>; resolve: (v: boolean) => void }> = new Map()
  private undoDelay: number

  constructor(undoDelaySeconds: number = 5) {
    this.undoDelay = undoDelaySeconds * 1000
  }

  enqueue(message: OutgoingMessage, sendFn: (msg: OutgoingMessage) => Promise<void>): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(async () => {
        this.queue.delete(message.id)
        try {
          await sendFn(message)
          resolve(true)
        } catch {
          resolve(false)
        }
      }, this.undoDelay)

      this.queue.set(message.id, { message, timer, resolve })
    })
  }

  cancel(messageId: string): boolean {
    const entry = this.queue.get(messageId)
    if (!entry) return false

    clearTimeout(entry.timer)
    this.queue.delete(messageId)
    entry.resolve(false)
    return true
  }

  setDelay(seconds: number): void {
    this.undoDelay = seconds * 1000
  }
}
