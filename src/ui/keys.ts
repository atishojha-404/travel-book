// Shared keyboard helpers for the app's global shortcuts.

/** Keys typed into a field belong to the field, not to the app's shortcuts. */
export const isTyping = (t: EventTarget | null): t is HTMLElement =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/** The letter a key stands for in a shortcut: its own, or where the letters are not Latin the one in its place on a Latin keyboard. */
export const letterOf = (e: { key: string; code: string }): string =>
  (/^[\p{L}\p{M}]$/u.test(e.key) && !/\p{Script=Latin}/u.test(e.key) ? /^Key([A-Z])$/.exec(e.code)?.[1] ?? e.key : e.key).toLowerCase()

/** On these Ctrl + a letter moves the cursor in a field, and shortcuts are with Cmd. */
const onApple = (): boolean => /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)

/** What Ctrl/Cmd+B and Ctrl/Cmd+I do to a text box; null for any other key. */
export function lookKey(e: { key: string; code: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): 'bold' | 'italic' | null {
  if (e.shiftKey || e.altKey || !(onApple() ? e.metaKey && !e.ctrlKey : e.ctrlKey || e.metaKey)) return null
  const k = letterOf(e)
  return k === 'b' ? 'bold' : k === 'i' ? 'italic' : null
}

/** A modal question or picker is open: global shortcuts wait until it is answered. */
export const dialogOpen = (): boolean => !!document.querySelector('[role="dialog"], [role="alertdialog"]')
