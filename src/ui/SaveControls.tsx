// Save button, the travelbook.json status next to it, and the Ctrl/Cmd+S shortcut. Lives in the Workspace header.
import { useEffect, useReducer } from 'react'
import { copyWhen } from '../core/backup'
import { Badge, Button } from './kit'
import { dialogOpen, isTyping } from './keys'
import { useBook } from './useBook'

type Tone = 'danger' | 'success' | 'accent' | 'neutral'

/** How the book stands to its saved copy, in words. Where Save downloads, that is the last copy downloaded. */
export function useSaveWords(canWrite: boolean): { label: string; tone: Tone } {
  const { projectState, projectWarning, backup } = useBook()
  const { copy } = backup
  const downloaded = !canWrite && projectState === 'saved' && copy?.by === 'download' ? copy.at : null
  // Its day passes while the app is open.
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!downloaded) return
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [downloaded])
  const label = {
    saved: canWrite ? (projectWarning ? `Saved, but the previous copy could not be kept: ${projectWarning}` : 'Saved to folder') : downloaded ? `Downloaded ${copyWhen(downloaded)}` : 'Matches travelbook.json',
    unsaved: canWrite ? 'Unsaved changes' : !copy ? 'Not backed up' : copy.by === 'download' ? 'Changed since your download' : 'Changed since travelbook.json',
    saving: 'Saving…',
    error: 'Save failed',
  }[projectState]
  return { label, tone: projectState === 'error' ? 'danger' : projectState === 'saved' ? 'success' : projectState === 'unsaved' ? 'accent' : 'neutral' }
}

/** `compact`: the words become a coloured dot (they are in the header's menu, and here for screen readers), and why saving failed is left to the header to show. */
export function SaveControls({ canWrite, compact = false }: { canWrite: boolean; compact?: boolean }) {
  const { projectState, projectError, saveProject, canSaveProject } = useBook()
  const { label, tone } = useSaveWords(canWrite)

  useEffect(() => {
    if (!canSaveProject) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 's') return
      e.preventDefault() // never the browser's own "save page" dialog
      if (dialogOpen()) return // a question is open: answer it first
      if (isTyping(e.target)) {
        // A field being edited commits on blur; do that first so the save includes the text.
        e.target.blur()
        setTimeout(() => void saveProject(), 0)
      } else void saveProject()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canSaveProject, saveProject])

  if (!canSaveProject) return null
  return (
    <>
      <Button variant="primary" size="sm" onClick={() => void saveProject()} disabled={projectState === 'saving'}
        title={canWrite ? 'Save travelbook.json in the trip folder (Ctrl/Cmd+S)' : 'This folder is open read-only: Save downloads travelbook.json (Ctrl/Cmd+S)'}>
        Save
      </Button>
      {/* As wide as the longest of the words where they are long, so that the header never wraps anew on an edit. */}
      {compact
        ? <span data-testid="project-status" data-state={projectState} title={label} className="tb-savedot"><span className="tb-sr-only">{label}</span></span>
        : <span data-testid="project-status" data-state={projectState} className={canWrite ? undefined : 'tb-header__copy'}><Badge tone={tone}>{label}</Badge></span>}
      {!compact && projectError && <span role="alert" className="tb-header__error">{projectError}</span>}
    </>
  )
}
