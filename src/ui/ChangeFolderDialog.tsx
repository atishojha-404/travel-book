import type { RefObject } from 'react'
import { FolderOpen } from 'lucide-react'
import { Button, Callout, Modal } from './kit'

interface Props {
  /** Why the last try to open a folder failed. */
  error: string | null
  /** Must be called straight from the click: the browser only shows a folder picker then. */
  onOpen(readOnly: boolean): void
  onClose(): void
  returnFocusTo?: RefObject<HTMLElement | null>
}

/** Change folder, where the browser can write to folders: the start card's two ways to open one. */
export function ChangeFolderDialog({ error, onOpen, onClose, returnFocusTo }: Props) {
  return (
    <Modal labelledBy="change-folder-title" onClose={onClose} returnFocusTo={returnFocusTo}>
      <h2 id="change-folder-title">Change folder</h2>
      <div className="tb-changefolder">
        <Button variant="primary" icon={<FolderOpen />} onClick={() => onOpen(false)}>Open trip folder</Button>
        <Button variant="ghost" size="sm" className="tb-start__readonly" onClick={() => onOpen(true)}>Can't choose your folder? Open it read-only</Button>
        {error && <Callout tone="error">{error}</Callout>}
      </div>
      <div className="tb-dialog-actions">
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </Modal>
  )
}
