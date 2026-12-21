// Save button, the travelbook.json status next to it, and the Ctrl/Cmd+S shortcut. Lives in the Workspace header.
import { useEffect } from 'react'
import { Badge, Button } from './kit'
import { dialogOpen, isTyping } from './keys'
import { useBook } from './useBook'

export function SaveControls({ canWrite }: { canWrite: boolean }) {
  const { projectState, projectError, projectWarning, projectTarget, saveProject, canSaveProject } = useBook()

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
  const label = {
    saved: canWrite ? (projectWarning ? `Saved, but the previous copy could not be kept: ${projectWarning}` : 'Saved to folder') : projectTarget === 'download' ? 'Downloaded travelbook.json' : 'Matches travelbook.json',
    unsaved: 'Unsaved changes',
    saving: 'Saving…',
    error: 'Save failed',
  }[projectState]
  return (
    <>
      <Button variant="primary" size="sm" onClick={() => void saveProject()} disabled={projectState === 'saving'}
        title={canWrite ? 'Save travelbook.json in the trip folder (Ctrl/Cmd+S)' : 'This browser cannot write to the folder: Save downloads travelbook.json (Ctrl/Cmd+S)'}>
        Save
      </Button>
      <span data-testid="project-status" data-state={projectState}>
        <Badge tone={projectState === 'error' ? 'danger' : projectState === 'saved' ? 'success' : projectState === 'unsaved' ? 'accent' : 'neutral'}>{label}</Badge>
      </span>
      {projectError && <span role="alert" className="tb-header__error">{projectError}</span>}
    </>
  )
}
