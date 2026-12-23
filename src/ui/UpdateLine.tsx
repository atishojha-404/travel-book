// The line that offers a new version while a trip is open. Workspace decides when it is there: like the backup line, it
// never moves a page someone is working on. Using it keeps the book first, and asks nothing if all could be kept.
import { useRef, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { Button, IconButton } from './kit'
import { restart } from './restart'
import { useBook } from './useBook'

export function UpdateLine({ busy, onClose }: { /** Something runs that would be lost: an export, or a save. */ busy: boolean; onClose(): void }) {
  const { settle, projectState } = useBook()
  const [problem, setProblem] = useState<string | null>(null)
  const [going, setGoing] = useState(false)
  const now = useRef({ busy, projectState })
  now.current = { busy, projectState }

  async function use() {
    setProblem(null); setGoing(true)
    // A field commits what was typed as it is left.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    await new Promise((ok) => setTimeout(ok, 0))
    const unfinished = document.querySelector<HTMLElement>('[data-unfinished]')
    if (unfinished) { setGoing(false); setProblem('Add or clear the name you typed first.'); unfinished.focus(); return }
    const kept = await settle()
    if (now.current.busy) { setGoing(false); return }
    if (!kept && now.current.projectState !== 'saved') {
      setGoing(false); setProblem('The last changes could not be kept in this browser. Press Save first, then use the new version.')
      return
    }
    restart()
  }
  return (
    <div data-testid="update-line" className="tb-notice tb-update">
      <RefreshCw className="tb-icon" aria-hidden="true" />
      <p role="status">{problem ?? (busy ? 'A new version is ready. You can use it when this is done.' : 'A new version is ready. Your book is kept; you then open the trip again.')}</p>
      <Button size="sm" disabled={busy || going} onClick={() => void use()}>Use it now</Button>
      <IconButton size="sm" label="Close this message" icon={<X />} onClick={onClose} />
    </div>
  )
}
