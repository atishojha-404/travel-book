import { Button, Modal, ProgressBar } from './kit'

/** While the list of what is in a zip is read. */
export function ZipLooking({ onCancel }: { onCancel(): void }) {
  return (
    <Modal labelledBy="looking-title" onClose={onCancel}>
      <h2 id="looking-title">Looking into the zip</h2>
      <ProgressBar label="Looking into the zip" value={null} valueText="Finding the photos in it" />
      <div className="tb-dialog-actions"><Button onClick={onCancel}>Cancel</Button></div>
    </Modal>
  )
}
