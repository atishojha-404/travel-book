// Save button, the travelbook.json status next to it, and the Ctrl/Cmd+S shortcut. Lives in the Workspace header.
import { useEffect, useReducer } from 'react'
import { copyWhen } from '../core/backup'
import { Badge, Button } from './kit'
import { dialogOpen, isTyping } from './keys'
import { useBook } from './useBook'

export function SaveControls({ canWrite }: { canWrite: boolean }) {
  const { projectState, projectError, projectWarning, backup, saveProject, canSaveProject } = useBook()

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

  // Where Save downloads, the words tell how the book stands to the last copy. Its day passes while the app is open.
  const { copy } = backup
  const downloaded = !canWrite && projectState === 'saved' && copy?.by === 'download' ? copy.at : null
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!downloaded) return
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [downloaded])

  if (!canSaveProject) return null
  const label = {
    saved: canWrite ? (projectWarning ? `Saved, but the previous copy could not be kept: ${projectWarning}` : 'Saved to folder') : downloaded ? `Downloaded ${copyWhen(downloaded)}` : 'Matches travelbook.json',
    unsaved: canWrite ? 'Unsaved changes' : !copy ? 'Not backed up' : copy.by === 'download' ? 'Changed since your download' : 'Changed since travelbook.json',
    saving: 'Saving…',
    error: 'Save failed',
  }[projectState]
  return (
    <>
      <Button variant="primary" size="sm" onClick={() => void saveProject()} disabled={projectState === 'saving'}
        title={canWrite ? 'Save travelbook.json in the trip folder (Ctrl/Cmd+S)' : 'This folder is open read-only: Save downloads travelbook.json (Ctrl/Cmd+S)'}>
        Save
      </Button>
      {/* As wide as the longest of the words where they are long, so that the header never wraps anew on an edit. */}
      <span data-testid="project-status" data-state={projectState} className={canWrite ? undefined : 'tb-header__copy'}>
        <Badge tone={projectState === 'error' ? 'danger' : projectState === 'saved' ? 'success' : projectState === 'unsaved' ? 'accent' : 'neutral'}>{label}</Badge>
      </span>
      {projectError && <span role="alert" className="tb-header__error">{projectError}</span>}
    </>
  )
}
