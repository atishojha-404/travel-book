// The app loads some of its parts when they are first needed. What is said when one can't be had.

/** The words of Chrome, Firefox and Safari for a script or file that did not come, and the app's own. */
const LACKING = /dynamically imported module|Importing a module script failed|Failed to fetch|NetworkError when|Load failed|could not load|could not start$|fetching of the wasm/i

/** For an error that means a part of the app is lacking, what to tell the person; else null. */
export function missingPart(error: string, again = 'export again'): string | null {
  if (!LACKING.test(error)) return null
  return navigator.onLine === false
    ? 'This part of the app needs internet. Your book is safe: keep this window open, and try again when you are connected.'
    : `A newer version of the app is out. Your book is safe: reload the page, then ${again}.`
}
