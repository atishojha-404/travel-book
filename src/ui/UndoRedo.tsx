// Undo / Redo buttons and the Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y shortcuts, for every screen.
// The single handler lives here (in the Workspace nav); it ignores keys typed into fields and waits while a
// question or picker is open.
import { useEffect } from 'react'
import { dialogOpen, isTyping } from './keys'
import { useBook } from './useBook'

export function UndoRedo() {
  const { undo, redo, canUndo, canRedo } = useBook()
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
  const btn = { padding: '3px 10px', fontSize: 14 }
  return (
    <>
      <button type="button" style={btn} onClick={undo} disabled={!canUndo} title="Ctrl/Cmd+Z">Undo</button>
      <button type="button" style={btn} onClick={redo} disabled={!canRedo} title="Ctrl/Cmd+Shift+Z">Redo</button>
    </>
  )
}
