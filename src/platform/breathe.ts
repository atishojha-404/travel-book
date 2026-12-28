/** Lets the page do what waits: draw, and take a press. Quicker than a timer, which browsers hold back. */
export function breathe(signal?: AbortSignal): Promise<void> {
  return new Promise((ok, no) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => { port1.close(); if (signal?.aborted) no(new DOMException('Called off', 'AbortError')); else ok() }
    port2.postMessage(null)
  })
}
