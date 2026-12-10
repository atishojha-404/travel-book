// "Choose a photo" for the editor (replace a photo, add one to a page): every photo of the book, dated
// ones by day and undated ones last, in the same windowed grid as the Pick screen.
import { useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { PhotoRef } from '../../core/model'
import { Button } from '../kit'
import { formatDay } from '../PickScreen'
import { PhotoGrid, PhotoThumb, type GridSection } from '../PhotoGrid'

interface Props {
  photos: PhotoRef[]
  /** Outlined as the current choice. */
  current?: string
  onPick(photoId: string): void
  onCancel(): void
}

/** A modal: takes focus on open, keeps Tab inside, Escape or a backdrop click cancels, and focus goes back to the opener. */
export function PhotoPicker({ photos, current, onPick, onCancel }: Props) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const opener = document.activeElement
    box.current?.focus()
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  const sections = useMemo<GridSection<PhotoRef>[]>(() => {
    const days = new Map<string, PhotoRef[]>()
    const undated: PhotoRef[] = []
    for (const p of [...photos].sort((a, b) => (a.takenAt ?? '').localeCompare(b.takenAt ?? '') || a.relPath.localeCompare(b.relPath))) {
      const d = p.takenAt?.slice(0, 10)
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) { const l = days.get(d) ?? []; l.push(p); days.set(d, l) } else undated.push(p)
    }
    const header = (t: string) => <h3 className="tb-editor__picker-day">{t}</h3>
    const out: GridSection<PhotoRef>[] = [...days].map(([d, items]) => ({ key: d, header: header(`${formatDay(d)} (${items.length})`), items }))
    if (undated.length) out.push({ key: 'undated', header: header(`No date (${undated.length})`), items: undated })
    return out
  }, [photos])

  const trap = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab') return
    const items = Array.from(box.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]'))
    const first = items[0], last = items[items.length - 1]
    const active = document.activeElement
    if (!first || active === box.current) { e.preventDefault(); (e.shiftKey ? last : first)?.focus() }
    else if (e.shiftKey && active === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus() }
  }

  return (
    <div className="tb-dialog-backdrop" onKeyDown={trap} onClick={(e) => { if (e.target === e.currentTarget) onCancel() }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Choose a photo" className="tb-dialog tb-editor__picker">
        <div className="tb-editor__picker-head">
          <h2>Choose a photo</h2>
          <Button size="sm" onClick={onCancel}>Cancel</Button>
        </div>
        {photos.length === 0
          ? <p className="tb-hint">This book has no photos.</p>
          : <PhotoGrid sections={sections} itemKey={(p) => p.id} label="Photos" renderItem={(p) => (
              <button type="button" aria-label={p.relPath} title={p.relPath} aria-current={p.id === current || undefined} onClick={() => onPick(p.id)}
                className="tb-editor__picker-tile">
                <PhotoThumb id={p.id} alt="" />
              </button>
            )} />}
      </div>
    </div>
  )
}
