import { useEffect, useRef, useState } from 'react'

/**
 * Files dropped anywhere on the page; true while some are held over it. Without this the browser would leave the app to
 * show the file. `onDrop` is told when a folder was among them, which a page can only be given through its button.
 */
export function useFileDrop(onDrop: (files: File[], folder: boolean) => void): boolean {
  const [over, setOver] = useState(false)
  const act = useRef(onDrop)
  useEffect(() => { act.current = onDrop })
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    const onOver = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(true) } }
    const onLeave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) } // out of the window
    const onDropped = (e: DragEvent) => {
      setOver(false)
      if (!files(e)) return
      e.preventDefault()
      const { items, files: all } = e.dataTransfer!
      const folders = Array.from(items ?? []).map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null)).filter((x) => x?.isDirectory).map((x) => x!.name)
      act.current(Array.from(all).filter((f) => !folders.includes(f.name)), folders.length > 0)
    }
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDropped)
    return () => { window.removeEventListener('dragover', onOver); window.removeEventListener('dragleave', onLeave); window.removeEventListener('drop', onDropped) }
  }, [])
  return over
}
