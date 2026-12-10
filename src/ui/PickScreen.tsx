// Pick screen: the trip's photos by day, auto-picked ones outlined; click to toggle. Photos with
// no date and videos are shown dimmed (they cannot be placed in the book). Also the per-day pick
// target, camera clock corrections and the Build / Rebuild button.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { formatOffset, groupByDay, parseOffset, type MediaItem } from '../core/media'
import type { Book } from '../core/model'
import { setCameraOffset, setPicks } from '../core/ops'
import { PageSizeSetting } from './PageSizeSetting'
import { PhotoGrid, PhotoThumb, type GridSection } from './PhotoGrid'
import { useBook } from './useBook'

export const PICKS_PER_DAY = 8
export const MIN_PER_DAY = 2
export const MAX_PER_DAY = 15

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 'YYYY-MM-DD' -> '5 Nov 2024', read with UTC getters so the viewer's timezone never shifts the day. */
export function formatDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

interface Cell { id: string; label: string; item?: MediaItem; reason?: string }

const NO_DATE = 'No date: it cannot be placed on a day'
const VIDEO = 'Video: videos are not used in the book'

interface Props {
  items: MediaItem[]
  videos: string[]
  perDay: number
  onPerDay(n: number): void
  onBuild(): void
  /** The user chose another page size (the Workspace decides whether that needs a rebuild). */
  onTrim(trim: Book['trim']): void
  hasPages: boolean
  /** Thumbnails/features still arriving: re-picking and building wait for them. */
  busy: boolean
  status?: ReactNode
}

export function PickScreen({ items, videos, perDay, onPerDay, onBuild, onTrim, hasPages, busy, status }: Props) {
  const { book, apply } = useBook()
  const picked = useMemo(() => new Set(book.picks), [book.picks])
  const days = useMemo(() => groupByDay(items, book.cameraOffsetsMin), [items, book.cameraOffsetsMin])

  const sections = useMemo<GridSection<Cell>[]>(() => {
    const out: GridSection<Cell>[] = []
    for (const d of days) {
      const undated = d.date === 'undated'
      const cells = d.items.map<Cell>((it) => ({ id: it.id, label: it.relPath, item: it, ...(undated ? { reason: NO_DATE } : {}) }))
      const n = undated ? 0 : d.items.filter((it) => picked.has(it.id)).length
      out.push({
        key: d.date, items: cells,
        header: (
          <h3 style={{ margin: 0, fontSize: 16 }}>
            {undated ? 'Undated' : `Day ${d.day} · ${formatDay(d.date)}`}{' '}
            <span style={{ fontWeight: 400, opacity: 0.7 }}>{undated ? `${cells.length} not used` : `${n}/${cells.length} picked`}</span>
          </h3>
        ),
      })
    }
    if (videos.length) {
      out.push({
        key: 'videos', items: videos.map<Cell>((v) => ({ id: `video:${v}`, label: v, reason: VIDEO })),
        header: <h3 style={{ margin: 0, fontSize: 16 }}>Videos <span style={{ fontWeight: 400, opacity: 0.7 }}>{videos.length} not used</span></h3>,
      })
    }
    return out
  }, [days, videos, picked])

  const pickable = useMemo(() => new Set(days.filter((d) => d.date !== 'undated').flatMap((d) => d.items.map((i) => i.id))), [days])
  const pickedCount = book.picks.filter((id) => pickable.has(id)).length
  const cameras = useMemo(() => [...new Set(items.map((i) => i.camera).filter((c): c is string => !!c))].sort(), [items])

  function toggle(id: string) {
    apply(setPicks(picked.has(id) ? book.picks.filter((p) => p !== id) : [...book.picks, id]))
  }

  const renderCell = (c: Cell) => {
    const on = !c.reason && picked.has(c.id)
    return (
      <button type="button" aria-pressed={c.reason ? undefined : on} disabled={!!c.reason}
        aria-label={c.reason ? `${c.label} (${c.reason.split(':')[0].toLowerCase()})` : `${c.label}${on ? ', picked' : ', not picked'}`}
        title={c.reason ?? c.label} onClick={() => toggle(c.id)}
        style={{
          position: 'relative', width: '100%', height: '100%', padding: 0, border: 'none', background: 'none', cursor: c.reason ? 'not-allowed' : 'pointer',
          opacity: c.reason ? 0.4 : 1, outline: on ? '4px solid #2f9e5b' : '1px solid #0002', outlineOffset: on ? -4 : -1, borderRadius: 4, overflow: 'hidden',
        }}>
        {c.item ? <PhotoThumb id={c.id} alt={c.label} /> : (
          <div style={{ width: '100%', height: '100%', background: '#0002', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, wordBreak: 'break-all', padding: 6, boxSizing: 'border-box' }}>{c.label}</div>
        )}
        {c.reason && <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: '#000a', color: '#fff', fontSize: 11, padding: '2px 4px' }}>{c.reason.split(':')[0]}</span>}
        {on && <span aria-hidden style={{ position: 'absolute', top: 4, right: 4, background: '#2f9e5b', color: '#fff', borderRadius: '50%', width: 20, height: 20, lineHeight: '20px', fontSize: 13, textAlign: 'center' }}>✓</span>}
      </button>
    )
  }

  return (
    <div data-testid="pick-screen" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, padding: '12px 16px', boxSizing: 'border-box', gap: 10 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', fontSize: 15 }}>
        <strong data-testid="pick-count">{pickedCount} of {pickable.size} photos picked</strong>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          Photos per day
          <input type="range" min={MIN_PER_DAY} max={MAX_PER_DAY} value={perDay} disabled={busy} onChange={(e) => onPerDay(Number(e.target.value))} />
          <output>{perDay}</output>
        </label>
        <span style={{ opacity: 0.7, fontSize: 13 }}>Moving the slider re-picks the best photos of each day and replaces manual changes.</span>
        <button type="button" onClick={onBuild} disabled={busy || pickedCount === 0} style={{ marginLeft: 'auto' }}>{hasPages ? 'Rebuild layout' : 'Build book'}</button>
      </div>
      {hasPages && <p style={{ margin: 0, fontSize: 13, opacity: 0.7 }}>Pick changes reach the book when you rebuild the layout, which replaces your page edits and regenerates the crew page's names and faces from the crew list.</p>}
      {status}
      <details open>
        <summary>Book settings</summary>
        <PageSizeSetting trim={book.trim} onChange={onTrim} />
        {hasPages && <p style={{ margin: '4px 0', fontSize: 13, opacity: 0.7 }}>Changing the page size lays the pages out again (you are asked first).</p>}
      </details>
      {cameras.length > 0 && (
        <details>
          <summary>Camera clocks ({cameras.length})</summary>
          <p style={{ margin: '4px 0', fontSize: 13, opacity: 0.8 }}>If a camera&apos;s clock was off, enter the correction as hours:minutes (for example +1:30 or -0:45); photos are regrouped by the corrected time.</p>
          {cameras.map((c) => <ClockField key={c} camera={c} />)}
        </details>
      )}
      <PhotoGrid label="Trip photos" sections={sections} itemKey={(c) => c.id} renderItem={renderCell} />
    </div>
  )
}

function ClockField({ camera }: { camera: string }) {
  const { book, apply } = useBook()
  const stored = book.cameraOffsetsMin[camera] ?? 0
  const [text, setText] = useState(formatOffset(stored))
  const [bad, setBad] = useState(false)
  useEffect(() => { setText(formatOffset(stored)); setBad(false) }, [stored])
  function commit() {
    const m = parseOffset(text)
    if (m === null) { setBad(true); return }
    setBad(false)
    apply(setCameraOffset(camera, m))
    setText(formatOffset(m))
  }
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0' }}>
      <label>{camera}{' '}
        <input aria-label={`Clock offset for ${camera}`} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') commit() }} aria-invalid={bad} style={{ width: 70 }} />
      </label>
      {bad && <span role="alert" style={{ color: '#b3261e', fontSize: 13 }}>Use hours:minutes, like +1:30 or -0:45</span>}
    </div>
  )
}
