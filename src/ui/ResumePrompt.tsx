import { useState } from 'react'
import { ConfirmDialog } from './ConfirmDialog'

interface Props {
  tripName: string
  savedAt: string // ISO
  onContinue(): void
  onStartFresh(): void
  /** Why starting fresh failed (the saved book could not be discarded). */
  error?: string | null
}

/** Shown when a folder with an autosaved book is opened: continue (default) or start over. */
export function ResumePrompt({ tripName, savedAt, onContinue, onStartFresh, error }: Props) {
  const [confirming, setConfirming] = useState(false)
  const when = new Date(savedAt)
  return (
    <main style={{ padding: 24, maxWidth: 520, margin: '10vh auto 0' }}>
      <h1>{tripName}</h1>
      <p>You have a book in progress for this trip{Number.isNaN(when.getTime()) ? '' : `, saved ${when.toLocaleString()}`}.</p>
      {error && <p role="alert" style={{ color: '#b3261e' }}>{error}</p>}
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" autoFocus onClick={onContinue}>Continue where you left off</button>
        <button type="button" onClick={() => setConfirming(true)}>Start fresh</button>
      </div>
      {confirming && (
        <ConfirmDialog title="Start fresh?" confirmLabel="Discard and start fresh" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); onStartFresh() }}
          message="This discards the saved book for this trip (its picks, crew and page edits) and picks the photos again." />
      )}
    </main>
  )
}
