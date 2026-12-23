import { Button, Card, ProgressBar } from './kit'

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
