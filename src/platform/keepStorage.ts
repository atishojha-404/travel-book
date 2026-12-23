// Asking the browser not to clear what the app has stored (the autosave, earlier versions, uploaded stickers).

let asked: Promise<boolean> | null = null

/**
 * Asks once while the app is open, whoever calls it, and tells whether the browser agreed. Call it straight from a
 * click: a browser that asks the person (Firefox) wants one. Never rejects; without an answer everything goes on as before.
 */
export function askToKeepStorage(): Promise<boolean> {
  return (asked ??= (async () => {
    try { return (await navigator.storage?.persist?.()) ?? false } catch { return false }
  })())
}
