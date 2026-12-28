// Shared keyboard helpers for the app's global shortcuts.

/** Keys typed into a field belong to the field, not to the app's shortcuts. */
export const isTyping = (t: EventTarget | null): t is HTMLElement =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/** The letter a key stands for in a shortcut: its own, or where the letters are not Latin the one in its place on a Latin keyboard. */
export const letterOf = (e: { key: string; code: string }): string =>
  (/^[\p{L}\p{M}]$/u.test(e.key) && !/\p{Script=Latin}/u.test(e.key) ? /^Key([A-Z])$/.exec(e.code)?.[1] ?? e.key : e.key).toLowerCase()

/** A modal question or picker is open: global shortcuts wait until it is answered. */
export const dialogOpen = (): boolean => !!document.querySelector('[role="dialog"], [role="alertdialog"]')
