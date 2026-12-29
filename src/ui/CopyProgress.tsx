import { useEffect, useRef, type RefObject } from 'react'
import { Button, Card, Modal, ProgressBar } from './kit'

/** While photos are copied into the browser. */
export function CopyProgress({ name, done, total, onCancel }: { name: string; done: number; total: number; onCancel(): void }) {
  // The dialog that had the focus is gone. Not Cancel: the key that made the trip may still be down.
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  return (
    <Card className="tb-start__card tb-copying">
      <p className="tb-opening__eyebrow">Copying photos</p>
      <h1 ref={title} tabIndex={-1} className="tb-display tb-resume__title">{name}</h1>
      <ProgressBar label="Copying photos" value={(done / Math.max(1, total)) * 100} valueText={`${done} of ${total} photos`} />
      <p role="status" className="tb-hint">{done} of {total} photos copied. Keep this page open until it&apos;s done.</p>
      <Button onClick={onCancel}>Cancel</Button>
    </Card>
  )
}

/** While photos are copied into a trip that is open: over it, as it stays as it is. */
export function AddingDialog({ done, total, onStop, returnFocusTo }: { done: number; total: number; onStop(): void; returnFocusTo?: RefObject<HTMLElement | null> }) {
  return (
    <Modal labelledBy="adding-title" onClose={onStop} returnFocusTo={returnFocusTo}>
      <h2 id="adding-title">Adding photos</h2>
      <ProgressBar label="Adding photos" value={(done / Math.max(1, total)) * 100} valueText={`${done} of ${total} photos`} />
      <p role="status" className="tb-hint">{done} of {total} photos copied. Keep this page open until it&apos;s done.</p>
      <div className="tb-dialog-actions"><Button onClick={onStop}>Stop</Button></div>
    </Modal>
  )
}
