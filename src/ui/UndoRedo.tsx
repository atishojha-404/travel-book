// Undo / Redo buttons and the Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y shortcuts, for every screen.
// The single handler lives here (in the Workspace header); it ignores keys typed into fields and waits while a
// question or picker is open.
import { Redo2, Undo2 } from 'lucide-react'
import { useEffect } from 'react'
import { IconButton } from './kit'
import { dialogOpen, isTyping } from './keys'
import { useBook } from './useBook'

export function UndoRedo() {
  const { undo, redo, canUndo, canRedo } = useBook()
  /** Not every browser takes the focus from a field when a button is pressed, and a field left later would put its words back. */
  const after = (f: () => void) => () => { if (isTyping(document.activeElement)) document.activeElement.blur(); f() }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || !(e.ctrlKey || e.metaKey) || dialogOpen()) return
      const k = e.key.toLowerCase()
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      else if (k === 'y') { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])
  return (
    <>
      <IconButton label="Undo" icon={<Undo2 size={18} />} onClick={after(undo)} disabled={!canUndo} title="Undo (Ctrl/Cmd+Z)" />
      <IconButton label="Redo" icon={<Redo2 size={18} />} onClick={after(redo)} disabled={!canRedo} title="Redo (Ctrl/Cmd+Shift+Z)" />
    </>
  )
}
