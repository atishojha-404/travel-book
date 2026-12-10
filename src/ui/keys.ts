// Shared keyboard helpers for the app's global shortcuts.

/** Keys typed into a field belong to the field, not to the app's shortcuts. */
export const isTyping = (t: EventTarget | null): t is HTMLElement =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/** A modal question or picker is open: global shortcuts wait until it is answered. */
export const dialogOpen = (): boolean => !!document.querySelector('[role="dialog"], [role="alertdialog"]')
