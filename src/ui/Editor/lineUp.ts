// Whether things catch on each other while they are dragged. A habit of the person, not of a book: kept in this browser.
const KEY = 'tb-line-up'
export function lineUpOn(): boolean { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } }
export function setLineUpOn(on: boolean): void {
  try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'off') } catch { /* then only until the page is left */ }
}
