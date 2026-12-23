/** Keeps the screen on while something long runs, as a phone that goes to sleep stops it. Returns what lets it go. */
export function keepAwake(): () => void {
  let on = true
  let lock: { release(): Promise<void> } | null = null
  const ask = async () => {
    try {
      const got = await (navigator as { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')
      if (on) lock = got ?? null
      else await got?.release()
    } catch { /* refused, as with a nearly empty battery: it runs all the same */ }
  }
  // Leaving the page ends it.
  const back = () => { if (document.visibilityState === 'visible') void ask() }
  document.addEventListener('visibilitychange', back)
  void ask()
  return () => {
    on = false
    document.removeEventListener('visibilitychange', back)
    void lock?.release().catch(() => {})
    lock = null
  }
}
