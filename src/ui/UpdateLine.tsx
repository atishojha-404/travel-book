// The line that offers a new version while a trip is open. Workspace decides when it is there: like the backup line, it
// never moves a page someone is working on. Using it keeps the book first, and asks nothing if all could be kept.
import { RefreshCw, X } from 'lucide-react'
import { Button, IconButton } from './kit'
import { useRestart } from './useRestart'

export function UpdateLine({ busy, onClose }: { /** Something runs that would be lost: an export, or a save. */ busy: boolean; onClose(): void }) {
  const { go, going, problem } = useRestart(busy, 'use the new version')
  return (
    <div data-testid="update-line" className="tb-notice tb-update">
      <RefreshCw className="tb-icon" aria-hidden="true" />
      <p role="status">{problem ?? (busy ? 'A new version is ready. You can use it when this is done.' : 'A new version is ready. Your book is kept first.')}</p>
      <Button size="sm" disabled={busy || going} onClick={() => void go()}>Use it now</Button>
      <IconButton size="sm" label="Close this message" icon={<X />} onClick={onClose} />
    </div>
  )
}
