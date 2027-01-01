// A slow board may still be booting at the end of an MCP request. Let the
// next call from the same agent pick up its run, including any serial output.
type Trial<T> = { key: string; cancel: AbortController; result: Promise<T>; expiry?: NodeJS.Timeout }

export class CircuitTrials<T> {
  private active = new Map<string, Trial<T>>()

  private wait: number
  private keep: number

  constructor(wait = 35_000, keep = 60_000) {
    this.wait = wait
    this.keep = keep
  }

  async run(owner: string, key: string, stop: AbortSignal | undefined, execute: (signal: AbortSignal) => Promise<T>) {
    stop?.throwIfAborted()
    let trial = this.active.get(owner)
    if (!trial || trial.key !== key || trial.cancel.signal.aborted) {
      trial?.cancel.abort()
      const cancel = new AbortController()
      const signal = stop ? AbortSignal.any([stop, cancel.signal]) : cancel.signal
      const result = execute(signal)
      const current: Trial<T> = { key, cancel, result }
      const forget = () => {
        if (this.active.get(owner) === current) this.active.delete(owner)
        clearTimeout(current.expiry)
        signal.removeEventListener('abort', forget)
      }
      this.active.set(owner, current)
      signal.addEventListener('abort', forget, { once: true })
      const finished = () => {
        if (this.active.get(owner) === current) current.expiry = setTimeout(forget, this.keep).unref()
      }
      void result.then(finished, finished)
      trial = current
    }
    const next = Symbol()
    let timer: NodeJS.Timeout | undefined
    try {
      const piece = new Promise<typeof next>(resolve => { timer = setTimeout(resolve, this.wait, next) })
      const answer = await Promise.race([trial.result, piece])
      if (answer === next) return { ran: false, pending: true, why: 'Still compiling or simulating. Call run_circuit again with the same arguments to get the result.' }
      return answer
    } finally {
      clearTimeout(timer)
      // Only completed runs are consumed. A timeout leaves the worker running.
      if (trial.expiry && this.active.get(owner) === trial) trial.cancel.abort()
    }
  }
}
