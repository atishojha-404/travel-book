// The app loads some of its parts when they are first needed. What is said when one can't be had.
import { allKept, appInReach } from '../offline/room'
import { LOST_MS, inTime } from './latePart'

/** The words of Chrome, Firefox and Safari for a script or file that did not come, and the app's own. */
const LACKING = /dynamically imported module|Importing a module script failed|Failed to fetch|NetworkError when|Load failed|could not load|could not start$|fetching of the wasm/i

/** Whether an error means that a part of the app is lacking. */
export const isMissingPart = (error: string): boolean => LACKING.test(error)

/** What to tell the person of such an error; null for any other. Nobody is told to reload an app that would not come. */
export async function missingPart(error: string, again = 'export again'): Promise<string | null> {
  if (!isMissingPart(error)) return null
  // Lost on the way from the browser's own store: the part is there, and only a new page can ask for it anew.
  if (error.endsWith(': no answer') && await inTime(allKept(), 'the store', undefined, LOST_MS).catch(() => false)) {
    return `A part of the app did not load. Your book is safe: reload the page, then ${again}.`
  }
  return await appInReach()
    ? `A newer version of the app is out. Your book is safe: reload the page, then ${again}.`
    : 'This part of the app needs internet. Your book is safe: keep this window open, and try again when you are connected.'
}
