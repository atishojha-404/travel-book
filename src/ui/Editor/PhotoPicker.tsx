// "Choose a photo" for the editor (replace a photo, add one to a page): every photo of the book, dated
// ones by day and undated ones last, in the same windowed grid as the Pick screen.
import { useMemo } from 'react'
import type { PhotoRef } from '../../core/model'
import { Button, Modal, type ModalProps } from '../kit'
import { formatDay } from '../PickScreen'
import { PhotoGrid, PhotoThumb, type GridSection } from '../PhotoGrid'

interface Props {
  photos: PhotoRef[]
  /** Outlined as the current choice. */
  current?: string
  onPick(photoId: string): void
  onCancel(): void
  /** The button that opened the picker; focus goes back to it on close. */
  returnFocusTo?: ModalProps['returnFocusTo']
}

/** A modal (see kit/Modal): focus goes back to `returnFocusTo` on close. */
export function PhotoPicker({ photos, current, onPick, onCancel, returnFocusTo }: Props) {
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

  return (
    <Modal label="Choose a photo" className="tb-editor__picker" onClose={onCancel} returnFocusTo={returnFocusTo}>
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
    </Modal>
  )
}
