import { useEffect, useRef, useState } from 'react'

/**
 * Files dropped anywhere on the page; true while some are held over it. Without this the browser would leave the app to
 * show the file. `onDrop` is told the names of folders among them, which a page can only be given through its button.
 * Nothing is taken or shown while a dialog is open, unless that dialog takes files itself (`inDialog`).
 */
export function useFileDrop(onDrop: (files: File[], folders: string[]) => void, inDialog = false): boolean {
  const [over, setOver] = useState(false)
  const act = useRef({ onDrop, inDialog })
  useEffect(() => { act.current = { onDrop, inDialog } })
  useEffect(() => {
    const busy = () => !!document.querySelector('[aria-modal="true"]')
    const files = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    const onOver = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(!busy()) } }
    const onLeave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) } // out of the window
    const onDropped = (e: DragEvent) => {
      setOver(false)
      if (!files(e)) return
      e.preventDefault()
      if (busy() && !act.current.inDialog) return
      const { items, files: all } = e.dataTransfer!
      const folders = Array.from(items ?? []).map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null)).filter((x) => x?.isDirectory).map((x) => x!.name)
      act.current.onDrop(Array.from(all).filter((f) => !folders.includes(f.name)), folders)
    }
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDropped)
    return () => { window.removeEventListener('dragover', onOver); window.removeEventListener('dragleave', onLeave); window.removeEventListener('drop', onDropped) }
  }, [])
  return over
}
