import { app } from 'electron'
import { performance } from 'perf_hooks'
import { createWriteStream, WriteStream } from 'fs'
import { join } from 'path'

/**
 * Always-on performance log for pinpointing resource-intense moments.
 *
 * The core problem in this app is the SINGLE main-process event loop: every
 * better-sqlite3 query and the whole sync run synchronously on it, so any long
 * synchronous burst freezes the UI (the "hiccup"). This module makes those
 * moments visible:
 *
 *   • STALL detector — a self-correcting 200ms timer. When it fires late, the
 *     loop was blocked for the drift; we log how long AND what activity was
 *     running at that instant (the breadcrumb), which is the culprit.
 *   • SLOW ops — time()/timeAsync() wrap hot paths (IPC handlers, a sync cycle,
 *     recompute/reconcile, vault writes) and log any that exceed a threshold.
 *   • JANK — renderer long-tasks (UI thread blocked >50ms) reported via IPC.
 *   • Periodic HEARTBEAT — memory + the worst stall seen since the last beat.
 *
 * Output: one JSON object per line at `<userData>/perf.log`, mirrored to the
 * console for stalls/slow ops. Low overhead (a timestamp per op, one 200ms
 * timer), so it stays on in normal use.
 */

const SAMPLE_INTERVAL_MS = 200 // stall-detector tick
const STALL_THRESHOLD_MS = 100 // a loop block this long is a "hiccup"
const SLOW_OP_THRESHOLD_MS = 60 // a timed op this slow gets logged
const HEARTBEAT_MS = 30_000

class PerfLog {
  private stream: WriteStream | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private heartbeat: ReturnType<typeof setInterval> | null = null
  private lastTick = 0
  private current = 'idle' // what the loop is doing right now (for stall attribution)
  private started = false
  private worstDriftSinceBeat = 0
  private stallCountSinceBeat = 0
  filePath = ''

  start(): void {
    if (this.started) return
    this.started = true
    try {
      this.filePath = join(app.getPath('userData'), 'perf.log')
      this.stream = createWriteStream(this.filePath, { flags: 'a' })
    } catch (e) {
      console.warn('[Perf] could not open log file:', (e as Error).message)
    }

    this.lastTick = performance.now()
    this.timer = setInterval(() => this.tick(), SAMPLE_INTERVAL_MS)
    this.timer.unref?.()
    this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_MS)
    this.heartbeat.unref?.()

    this.write({ type: 'start', pid: process.pid, thresholdMs: STALL_THRESHOLD_MS })
    console.log('[Perf] logging resource-intense moments to', this.filePath)
  }

  private tick(): void {
    const now = performance.now()
    const drift = now - this.lastTick - SAMPLE_INTERVAL_MS
    this.lastTick = now
    if (drift >= STALL_THRESHOLD_MS) {
      this.stallCountSinceBeat++
      if (drift > this.worstDriftSinceBeat) this.worstDriftSinceBeat = drift
      this.write({
        type: 'stall',
        blockedMs: Math.round(drift),
        during: this.current, // the synchronous activity that froze the loop
        mem: this.mem()
      })
    }
  }

  private beat(): void {
    this.write({
      type: 'heartbeat',
      mem: this.mem(),
      worstStallMs: Math.round(this.worstDriftSinceBeat),
      stalls: this.stallCountSinceBeat
    })
    this.worstDriftSinceBeat = 0
    this.stallCountSinceBeat = 0
  }

  private mem(): { rssMB: number; heapMB: number } {
    const m = process.memoryUsage()
    return { rssMB: Math.round(m.rss / 1048576), heapMB: Math.round(m.heapUsed / 1048576) }
  }

  private write(obj: Record<string, unknown>): void {
    let line: string
    try {
      line = JSON.stringify({ t: new Date().toISOString(), ...obj })
    } catch {
      return
    }
    try {
      this.stream?.write(line + '\n')
    } catch {
      /* ignore */
    }
    if (obj.type === 'stall' || obj.type === 'slow') console.warn('[Perf]', line)
  }

  /** Log an arbitrary event (sync cycle start/end, long-task, etc.). */
  event(type: string, data: Record<string, unknown> = {}): void {
    this.write({ type, ...data })
  }

  /** Wrap a synchronous hot path: sets the stall breadcrumb + logs if slow. */
  time<T>(label: string, fn: () => T): T {
    const prev = this.current
    this.current = label
    const start = performance.now()
    try {
      return fn()
    } finally {
      const dur = performance.now() - start
      this.current = prev
      if (dur >= SLOW_OP_THRESHOLD_MS) this.write({ type: 'slow', label, ms: Math.round(dur), sync: true })
    }
  }

  /**
   * Wrap an async hot path. The breadcrumb is restored when the sync entry slice
   * yields at the first await, and re-applied is not attempted — for attribution
   * we only need the SYNCHRONOUS slice that blocks, which stays labelled while it
   * runs. Logs the total wall time if it exceeds the threshold.
   */
  async timeAsync<T>(label: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.current
    this.current = label
    const start = performance.now()
    try {
      const r = fn()
      // Hand the loop back after the synchronous slice; keep timing to completion.
      this.current = prev
      return await r
    } finally {
      const dur = performance.now() - start
      if (this.current === label) this.current = prev
      if (dur >= SLOW_OP_THRESHOLD_MS) this.write({ type: 'slow', label, ms: Math.round(dur), sync: false })
    }
  }
}

export const perf = new PerfLog()
