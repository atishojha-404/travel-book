// Save button, the travelbook.json status next to it, and the Ctrl/Cmd+S shortcut. Lives in the Workspace nav.
import { useEffect } from 'react'
import { useBook } from './useBook'

const isTyping = (t: EventTarget | null): t is HTMLElement =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

export function SaveControls({ canWrite }: { canWrite: boolean }) {
  const { projectState, projectError, projectTarget, saveProject, canSaveProject } = useBook()

  useEffect(() => {
    if (!canSaveProject) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 's') return
      e.preventDefault() // never the browser's own "save page" dialog
      if (document.querySelector('[role="alertdialog"]')) return // a question is open: answer it first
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
    saved: canWrite ? 'Saved to folder' : projectTarget === 'download' ? 'Downloaded travelbook.json' : 'Matches travelbook.json',
    unsaved: 'Unsaved changes',
    saving: 'Saving…',
    error: 'Save failed',
  }[projectState]
  return (
    <>
      <button type="button" onClick={() => void saveProject()} disabled={projectState === 'saving'} style={{ padding: '3px 10px', fontSize: 14 }}
        title={canWrite ? 'Save travelbook.json in the trip folder (Ctrl/Cmd+S)' : 'This browser cannot write to the folder: Save downloads travelbook.json (Ctrl/Cmd+S)'}>
        Save
      </button>
      <span data-testid="project-status" data-state={projectState} style={{ fontSize: 13, opacity: 0.8, color: projectState === 'error' ? '#b3261e' : undefined }}>{label}</span>
      {projectError && <span role="alert" style={{ fontSize: 13, color: '#b3261e' }}>{projectError}</span>}
    </>
  )
}
