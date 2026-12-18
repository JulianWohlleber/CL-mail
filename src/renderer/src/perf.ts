// Renderer-side jank capture. A 'longtask' is any task that blocked the UI
// thread for >50ms (PerformanceObserver spec) — dropped frames, unresponsive
// input. We forward each to the main-process perf log so main-thread stalls and
// renderer jank sit in ONE timeline and can be correlated (e.g. a long task
// right after an ipc:MAIL_LIST return means rendering the thread list is heavy).

const LONG_TASK_THRESHOLD_MS = 80 // above the 50ms floor — only report real jank

/**
 * A tiny breadcrumb the app can set so a reported long task carries context
 * (e.g. "select-thread", "switch-folder"). Best-effort; never required.
 */
export function setPerfContext(context: string): void {
  ;(window as unknown as { __perfContext?: string }).__perfContext = context
}

export function initPerfObserver(): void {
  const api = (window as unknown as { api?: { perfLongTask?: (d: unknown) => void } }).api
  if (typeof PerformanceObserver === 'undefined' || !api?.perfLongTask) return
  try {
    const obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration < LONG_TASK_THRESHOLD_MS) continue
        api.perfLongTask!({
          ms: Math.round(entry.duration),
          context: (window as unknown as { __perfContext?: string }).__perfContext || null
        })
      }
    })
    obs.observe({ entryTypes: ['longtask'] })
  } catch {
    // longtask not supported in this engine — ignore.
  }
}
