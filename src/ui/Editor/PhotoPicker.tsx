// "Choose a photo" for the editor (replace a photo, add one to a page): every photo of the book, dated
// ones by day and undated ones last, in the same windowed grid as the Pick screen.
import { useEffect, useMemo } from 'react'
import type { PhotoRef } from '../../core/model'
import { formatDay } from '../PickScreen'
import { PhotoGrid, PhotoThumb, type GridSection } from '../PhotoGrid'

interface Props {
  photos: PhotoRef[]
  /** Outlined as the current choice. */
  current?: string
  onPick(photoId: string): void
  onCancel(): void
}

export function PhotoPicker({ photos, current, onPick, onCancel }: Props) {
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
    const header = (t: string) => <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>{t}</h3>
    const out: GridSection<PhotoRef>[] = [...days].map(([d, items]) => ({ key: d, header: header(`${formatDay(d)} (${items.length})`), items }))
    if (undated.length) out.push({ key: 'undated', header: header(`No date (${undated.length})`), items: undated })
    return out
  }, [photos])

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0006', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10 }}
      onClick={(e) => { if (e.target === e.currentTarget) onCancel() }}>
      <div role="dialog" aria-modal="true" aria-label="Choose a photo"
        style={{ background: 'var(--bg)', color: 'var(--text-h)', padding: 16, borderRadius: 8, width: 'min(960px, 94vw)', height: 'min(720px, 88vh)', display: 'flex', flexDirection: 'column', gap: 8, boxShadow: '0 8px 30px #0006' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Choose a photo</h2>
          <button type="button" onClick={onCancel} style={{ marginLeft: 'auto' }}>Cancel</button>
        </div>
        {photos.length === 0
          ? <p>This book has no photos.</p>
          : <PhotoGrid sections={sections} itemKey={(p) => p.id} label="Photos" renderItem={(p) => (
              <button type="button" aria-label={p.relPath} title={p.relPath} aria-current={p.id === current || undefined} onClick={() => onPick(p.id)}
                style={{ width: '100%', height: '100%', padding: 0, border: p.id === current ? '3px solid #2f6fd6' : '1px solid var(--border)', background: 'none', cursor: 'pointer' }}>
                <PhotoThumb id={p.id} alt="" />
              </button>
            )} />}
      </div>
    </div>
  )
}
