// A fixed-row-height windowed grid: only the rows in view (plus a little overscan) are in the DOM,
// so a 1,000+ photo trip never holds more than a few dozen <img> (an unwindowed grid of
// dataUrl images took a real trip to 1.6 GB of renderer memory).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { usePhotoUrl } from './assets'

export interface GridSection<T> { key: string; header?: ReactNode; items: T[] }

interface Props<T> {
  sections: GridSection<T>[]
  itemKey(item: T): string
  renderItem(item: T): ReactNode
  cellW?: number
  cellH?: number
  gap?: number
  headerH?: number
  /** Rows kept rendered above and below the viewport. */
  overscan?: number
  label?: string
  style?: CSSProperties
}

interface RowDef<T> { key: string; top: number; h: number; header?: ReactNode; items?: T[] }

// Used when the element has no layout yet (tests, first paint).
const FALLBACK = { w: 960, h: 600 }

export function PhotoGrid<T>({ sections, itemKey, renderItem, cellW = 132, cellH = 120, gap = 6, headerH = 40, overscan = 3, label, style }: Props<T>) {
  const el = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(FALLBACK)
  const [scrollTop, setScrollTop] = useState(0)

  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const measure = () => setSize({ w: node.clientWidth || FALLBACK.w, h: node.clientHeight || FALLBACK.h })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(node)
    return () => ro.disconnect()
  }, [])

  const cols = Math.max(1, Math.floor((size.w + gap) / (cellW + gap)))
  const { rows, total } = useMemo(() => {
    const out: RowDef<T>[] = []
    let top = 0
    for (const s of sections) {
      if (s.header !== undefined) { out.push({ key: `${s.key}:h`, top, h: headerH, header: s.header }); top += headerH }
      for (let i = 0; i < s.items.length; i += cols) {
        out.push({ key: `${s.key}:${i}`, top, h: cellH + gap, items: s.items.slice(i, i + cols) })
        top += cellH + gap
      }
    }
    return { rows: out, total: top }
  }, [sections, cols, cellH, gap, headerH])

  // Rows are tall enough that one extra row of margin is a fair overscan unit.
  const margin = overscan * (cellH + gap)
  // The content can shrink under a stale scroll position (fewer photos, resize): clamp it.
  const top = Math.min(scrollTop, Math.max(0, total - size.h))
  const from = top - margin, to = top + size.h + margin
  const visible = rows.filter((r) => r.top + r.h >= from && r.top <= to)

  // rAF-throttled scroll tracking.
  const raf = useRef(0)
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  const onScroll = () => {
    if (raf.current) return
    raf.current = requestAnimationFrame(() => { raf.current = 0; if (el.current) setScrollTop(el.current.scrollTop) })
  }

  return (
    <div ref={el} onScroll={onScroll} role="group" aria-label={label} data-testid="photo-grid" style={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative', ...style }}>
      <div style={{ height: total, position: 'relative' }}>
        {visible.map((r) => (
          <div key={r.key} style={{ position: 'absolute', top: r.top, left: 0, right: 0, height: r.h, display: 'flex', gap, alignItems: r.header ? 'flex-end' : 'flex-start' }}>
            {r.header ?? r.items!.map((it) => <div key={itemKey(it)} style={{ width: cellW, height: cellH, flex: 'none' }}>{renderItem(it)}</div>)}
          </div>
        ))}
      </div>
    </div>
  )
}

/** A photo's cached thumbnail filling its cell, or the grey "Photo missing" placeholder. */
export function PhotoThumb({ id, alt }: { id: string; alt: string }) {
  const src = usePhotoUrl(id)
  const box: CSSProperties = { width: '100%', height: '100%', background: '#0001', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }
  if (src.state === 'missing') {
    return <div data-testid="photo-missing" style={{ ...box, background: '#d9d4cc', color: '#6d675e', fontSize: 13, textAlign: 'center' }}>Photo missing</div>
  }
  return (
    <div style={box}>
      {src.state === 'ready' && <img data-testid="thumb" data-id={id} src={src.value} alt={alt} draggable={false} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />}
    </div>
  )
}
