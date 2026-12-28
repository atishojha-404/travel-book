import { useEffect, useRef } from 'react'
import { isTyping } from './keys'
import { Button } from './kit'

interface Props {
  title: string
  message: string
  confirmLabel: string
  /** The way back, where "Cancel" would not say it. */
  cancelLabel?: string
  onConfirm(): void
  onCancel(): void
}

/** A small modal question; every use confirms a destructive step, so the confirm button is styled as danger. Cancel is focused first so Enter never confirms a destructive action by accident. */
export function ConfirmDialog({ title, message, confirmLabel, cancelLabel = 'Cancel', onConfirm, onCancel }: Props) {
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancel.current?.focus()
    // As in Modal: what Ctrl + A marked in here goes with it.
    return () => { if (!isTyping(document.activeElement)) window.getSelection()?.removeAllRanges() }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])
  return (
    <div className="tb-dialog-backdrop">
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-msg" className="tb-dialog">
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-msg">{message}</p>
        <div className="tb-dialog-actions">
          <Button ref={cancel} onClick={onCancel}>{cancelLabel}</Button>
          <Button variant="danger" onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  )
}
