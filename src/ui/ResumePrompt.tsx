import { useState, type ReactNode } from 'react'
import { BookOpen, FilePlus2, History, RotateCcw } from 'lucide-react'
import { ConfirmDialog } from './ConfirmDialog'
import { Button, Callout, Card } from './kit'

interface Alternate { source: 'file' | 'autosave'; savedAt: string | null; onChoose(): void }

interface Props {
  tripName: string
  /** Where the offered book comes from: the browser's autosave (default) or travelbook.json in the folder. */
  source?: 'autosave' | 'file'
  savedAt?: string | null // ISO
  /** Absent when there is nothing to continue (the project file was unreadable and no autosave exists). */
  onContinue?(): void
  onStartFresh(): void
  /** Back to the start screen, where the window has no button for it. */
  onBack?(): void
  /** The other saved copy, when both travelbook.json and an autosave exist and differ. */
  alternate?: Alternate | null
  /** Why travelbook.json could not be opened (damaged, or from a newer version). */
  problem?: string | null
  /** Why starting fresh failed (the saved book could not be discarded). */
  error?: string | null
  /** The opening progress (thumbnails still being made), shown under the choices. */
  status?: ReactNode
}

const when = (iso: string | null | undefined): string => {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString() : ''
}

/** Shown when a folder with a saved book is opened: continue (default) or start over. */
export function ResumePrompt({ tripName, source = 'autosave', savedAt = null, onContinue, onStartFresh, onBack, alternate = null, problem = null, error, status }: Props) {
  const [confirming, setConfirming] = useState(false)
  const at = when(savedAt)
  const altAt = when(alternate?.savedAt)
  const intro = !onContinue ? null
    : source === 'file'
      ? <>There is a saved book for this trip (travelbook.json){at ? `, saved ${at}` : ''}.{alternate && <> It is newer than the changes autosaved in this browser{altAt ? ` (${altAt})` : ''}.</>}</>
      : alternate
        ? <>You have unsaved changes in this browser{at ? `, from ${at}` : ''}, newer than travelbook.json{altAt ? ` (saved ${altAt})` : ''}.</>
        : <>You have a book in progress for this trip{at ? `, saved ${at}` : ''}.</>
  return (
    <main className="tb-start">
      <Card className="tb-start__card tb-resume">
        <p className="tb-opening__eyebrow">Welcome back</p>
        <h1 className="tb-display tb-resume__title">{tripName}</h1>
        {problem && (
          <Callout tone="error">
            travelbook.json in this folder could not be opened: {problem} It stays as it is until you save; you will be asked before it is replaced.
          </Callout>
        )}
        {intro && <p className="tb-resume__intro">{intro}</p>}
        {error && <Callout tone="error">{error}</Callout>}
        <div className="tb-resume__actions">
          {onContinue && <Button variant="primary" size="lg" icon={<BookOpen />} autoFocus onClick={onContinue}>Continue where you left off</Button>}
          {alternate && (
            <Button icon={<History />} onClick={alternate.onChoose}>
              {alternate.source === 'file' ? `Open travelbook.json from ${altAt || 'the folder'} instead` : `Use the autosave from ${altAt || 'this browser'} instead`}
            </Button>
          )}
          {onContinue
            ? <Button variant="ghost" icon={<RotateCcw />} onClick={() => setConfirming(true)}>Start fresh</Button>
            : <Button variant="primary" size="lg" icon={<FilePlus2 />} autoFocus onClick={onStartFresh}>Start a new book</Button>}
          {onBack && <Button variant="ghost" onClick={onBack}>Back to the start screen</Button>}
        </div>
        {status}
      </Card>
      {confirming && (
        <ConfirmDialog title="Start fresh?" confirmLabel="Discard and start fresh" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); onStartFresh() }}
          message={source === 'file' || alternate
            ? 'This starts a new book and picks the photos again. The unsaved changes in this browser are discarded; travelbook.json stays in the folder until you save, and you will be asked before it is replaced.'
            : 'This discards the saved book for this trip (its picks, crew and page edits) and picks the photos again.'} />
      )}
    </main>
  )
}
