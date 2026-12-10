import { useState } from 'react'
import { ConfirmDialog } from './ConfirmDialog'

interface Alternate { source: 'file' | 'autosave'; savedAt: string | null; onChoose(): void }

interface Props {
  tripName: string
  /** Where the offered book comes from: the browser's autosave (default) or travelbook.json in the folder. */
  source?: 'autosave' | 'file'
  savedAt?: string | null // ISO
  /** Absent when there is nothing to continue (the project file was unreadable and no autosave exists). */
  onContinue?(): void
  onStartFresh(): void
  /** The other saved copy, when both travelbook.json and an autosave exist and differ. */
  alternate?: Alternate | null
  /** Why travelbook.json could not be opened (damaged, or from a newer version). */
  problem?: string | null
  /** Why starting fresh failed (the saved book could not be discarded). */
  error?: string | null
}

const when = (iso: string | null | undefined): string => {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString() : ''
}

/** Shown when a folder with a saved book is opened: continue (default) or start over. */
export function ResumePrompt({ tripName, source = 'autosave', savedAt = null, onContinue, onStartFresh, alternate = null, problem = null, error }: Props) {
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
    <main style={{ padding: 24, maxWidth: 520, margin: '10vh auto 0' }}>
      <h1>{tripName}</h1>
      {problem && (
        <p role="alert" style={{ color: '#b3261e' }}>
          travelbook.json in this folder could not be opened: {problem} It stays as it is until you save; you will be asked before it is replaced.
        </p>
      )}
      {intro && <p>{intro}</p>}
      {error && <p role="alert" style={{ color: '#b3261e' }}>{error}</p>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {onContinue && <button type="button" autoFocus onClick={onContinue}>Continue where you left off</button>}
        {alternate && (
          <button type="button" onClick={alternate.onChoose}>
            {alternate.source === 'file' ? `Open travelbook.json from ${altAt || 'the folder'} instead` : `Use the autosave from ${altAt || 'this browser'} instead`}
          </button>
        )}
        {onContinue
          ? <button type="button" onClick={() => setConfirming(true)}>Start fresh</button>
          : <button type="button" autoFocus onClick={onStartFresh}>Start a new book</button>}
      </div>
      {confirming && (
        <ConfirmDialog title="Start fresh?" confirmLabel="Discard and start fresh" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); onStartFresh() }}
          message={source === 'file' || alternate
            ? 'This starts a new book and picks the photos again. The unsaved changes in this browser are discarded; travelbook.json stays in the folder until you save, and you will be asked before it is replaced.'
            : 'This discards the saved book for this trip (its picks, crew and page edits) and picks the photos again.'} />
      )}
    </main>
  )
}
