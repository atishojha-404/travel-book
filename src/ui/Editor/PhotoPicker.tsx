// "Choose a photo" for the editor (replace a photo, add one to a page): every photo of the book, dated
// ones by day and undated ones last, in the same windowed grid as the Pick screen.
import { useMemo } from 'react'
import type { MediaItem } from '../../core/media'
import type { PhotoRef } from '../../core/model'
import { useArrangement } from '../arrangement'
import { Button, Modal, type ModalProps } from '../kit'
import { formatDay } from '../PickScreen'
import { PhotoGrid, PhotoThumb, type GridSection } from '../PhotoGrid'

/** Compares after every time of the day. */
const NO_TIME = '~'

interface Props {
  photos: PhotoRef[]
  /** The trip's media, which know the day of a photo whose own data has none. */
  items?: readonly MediaItem[]
  /** Outlined as the current choice. */
  current?: string
  onPick(photoId: string): void
  onCancel(): void
  /** The button that opened the picker; focus goes back to it on close. */
  returnFocusTo?: ModalProps['returnFocusTo']
}

/** A modal (see kit/Modal): focus goes back to `returnFocusTo` on close. */
export function PhotoPicker({ photos, items, current, onPick, onCancel, returnFocusTo }: Props) {
  const { size, sideways } = useArrangement()
  const sections = useMemo<GridSection<PhotoRef>[]>(() => {
    const days = new Map<string, PhotoRef[]>()
    const undated: PhotoRef[] = []
    const dated = new Map(items?.flatMap((i) => (i.dated ? [[i.id, `${i.dated.day}T${i.dated.time ?? NO_TIME}`] as const] : [])))
    const at = (p: PhotoRef) => p.takenAt ?? dated.get(p.id) ?? ''
    for (const p of [...photos].sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0) || a.relPath.localeCompare(b.relPath))) {
      const d = at(p).slice(0, 10)
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) { const l = days.get(d) ?? []; l.push(p); days.set(d, l) } else undated.push(p)
    }
    const header = (t: string) => <h3 className="tb-editor__picker-day">{t}</h3>
    const out: GridSection<PhotoRef>[] = [...days].map(([d, items]) => ({ key: d, header: header(`${formatDay(d)} (${items.length})`), items }))
    if (undated.length) out.push({ key: 'undated', header: header(`No date (${undated.length})`), items: undated })
    return out
  }, [photos, items])

  return (
    <Modal label="Choose a photo" className="tb-editor__picker" onClose={onCancel} returnFocusTo={returnFocusTo}>
      <div className="tb-editor__picker-head">
        <h2>Choose a photo</h2>
        <Button size="sm" onClick={onCancel}>Cancel</Button>
      </div>
      {photos.length === 0
        ? <p className="tb-hint">This book has no photos.</p>
        : <PhotoGrid sections={sections} itemKey={(p) => p.id} label="Photos" columns={size === 'small' ? (sideways ? 6 : 3) : undefined} renderItem={(p) => (
            <button type="button" aria-label={p.relPath} title={p.relPath} aria-current={p.id === current || undefined} onClick={() => onPick(p.id)}
              className="tb-editor__picker-tile">
              <PhotoThumb id={p.id} alt="" />
            </button>
          )} />}
    </Modal>
  )
}
