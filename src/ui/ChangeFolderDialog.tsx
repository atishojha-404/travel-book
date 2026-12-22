import type { ReactNode, RefObject } from 'react'
import { FolderOpen } from 'lucide-react'
import { Button, Callout, Modal } from './kit'

/** The two ways to open a folder, named the same here and on the start card. */
export const OPEN_FOLDER = 'Open trip folder'
export const OPEN_READ_ONLY = "Can't choose your folder? Open it read-only"

interface Props {
  /** Why the last try to open a folder failed. */
  error: string | null
  /** Must be called straight from the click: the browser only shows a folder picker then. */
  onOpen(readOnly: boolean): void
  onClose(): void
  /** The start card's row for choosing a travelbook.json to go with the folder. */
  chooser: ReactNode
  returnFocusTo?: RefObject<HTMLElement | null>
}

/** Change folder, where the browser can write to folders: the start card's two ways to open one, and its travelbook.json row. */
export function ChangeFolderDialog({ error, onOpen, onClose, chooser, returnFocusTo }: Props) {
  return (
    <Modal labelledBy="change-folder-title" onClose={onClose} returnFocusTo={returnFocusTo}>
      <h2 id="change-folder-title">Change folder</h2>
      <div className="tb-changefolder">
        <Button variant="primary" icon={<FolderOpen />} onClick={() => onOpen(false)}>{OPEN_FOLDER}</Button>
        <Button variant="ghost" size="sm" className="tb-start__readonly" onClick={() => onOpen(true)}>{OPEN_READ_ONLY}</Button>
        {chooser}
        {error && <Callout tone="error">{error}</Callout>}
      </div>
      <div className="tb-dialog-actions">
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </Modal>
  )
}
