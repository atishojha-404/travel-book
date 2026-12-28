/** A worker that says its first word as the app's do, and then what the test makes of its jobs. */
export class FakeWorker extends EventTarget {
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  terminated = false
  constructor(starts = true) { super(); if (starts) queueMicrotask(() => this.say('started')) }
  say(data: unknown) { const e = new MessageEvent('message', { data }); this.dispatchEvent(e); this.onmessage?.(e) }
  breaks(message = '') { const e = Object.assign(new Event('error', { cancelable: true }), { message }) as ErrorEvent; this.dispatchEvent(e); this.onerror?.(e) }
  postMessage(_job: unknown) {}
  terminate() { this.terminated = true }
}
