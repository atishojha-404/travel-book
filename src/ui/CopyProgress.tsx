import { Button, Card, Modal, ProgressBar } from './kit'

/** While photos are copied into the browser. */
export function CopyProgress({ name, done, total, onCancel }: { name: string; done: number; total: number; onCancel(): void }) {
  return (
    <Card className="tb-start__card tb-copying">
      <p className="tb-opening__eyebrow">Copying photos</p>
      <h1 className="tb-display tb-resume__title">{name}</h1>
      <ProgressBar label="Copying photos" value={(done / Math.max(1, total)) * 100} valueText={`${done} of ${total} photos`} />
      <p role="status" className="tb-hint">{done} of {total} photos copied. Keep this page open until it&apos;s done.</p>
      <Button onClick={onCancel}>Cancel</Button>
    </Card>
  )
}

/** While photos are copied into a trip that is open: over it, as it stays as it is. */
export function AddingDialog({ done, total, onStop }: { done: number; total: number; onStop(): void }) {
  return (
    <Modal labelledBy="adding-title" onClose={onStop}>
      <h2 id="adding-title">Adding photos</h2>
      <ProgressBar label="Adding photos" value={(done / Math.max(1, total)) * 100} valueText={`${done} of ${total} photos`} />
      <p role="status" className="tb-hint">{done} of {total} photos copied. Keep this page open until it&apos;s done.</p>
      <div className="tb-dialog-actions"><Button onClick={onStop}>Stop</Button></div>
    </Modal>
  )
}
