// A fixed-row-height windowed grid: only the rows in view (plus a little overscan) are in the DOM,
// so a 1,000+ photo trip never holds more than a few dozen <img> (an unwindowed grid of
// dataUrl images took a real trip to 1.6 GB of renderer memory).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { usePhotoUrl } from './assets'

export interface GridSection<T> { key: string; header?: ReactNode; /** Where it needs more room than others. */ headerH?: number; items: T[] }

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
  /** The item whose row stays rendered wherever the grid is scrolled to, so that it can take and keep the focus. */
  pinned?: string | null
  /** Told how many tiles a row has. */
  colsRef?: RefObject<number>
  /** This many tiles in a row, as wide as the grid allows, in the shape of cellW x cellH. */
  columns?: number
  /** What scrolls, when the grid lies in a page that does rather than scrolling by itself. */
  scrollWith?: RefObject<HTMLElement | null>
}

interface RowDef<T> { key: string; top: number; h: number; header?: ReactNode; items?: T[] }

// Used when the element has no layout yet (tests, first paint).
const FALLBACK = { w: 960, h: 600 }

export function PhotoGrid<T>({ sections, itemKey, renderItem, cellW: tileW = 132, cellH: tileH = 120, gap = 6, headerH = 40, overscan = 3, label, style, pinned = null, colsRef, columns, scrollWith }: Props<T>) {
  const el = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(FALLBACK)
  const [scrollTop, setScrollTop] = useState(0)

  const remeasure = useRef(() => {})
  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const measure = () => {
      const outer = scrollWith?.current
      // The content box: the grid is padded so a lifted tile and its shadow are not clipped at the edges.
      const cs = getComputedStyle(node)
      const w = node.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
      setSize({ w: w > 0 ? w : FALLBACK.w, h: (outer ?? node).clientHeight || FALLBACK.h })
    }
    remeasure.current = measure
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(node)
    return () => ro.disconnect()
  }, [scrollWith])

  const cols = columns ?? Math.max(1, Math.floor((size.w + gap) / (tileW + gap)))
  const cellW = columns ? (size.w - gap * (columns - 1)) / columns : tileW
  const cellH = columns ? (cellW * tileH) / tileW : tileH
  const { rows, total } = useMemo(() => {
    const out: RowDef<T>[] = []
    let top = 0
    for (const s of sections) {
      if (s.header !== undefined) { const h = s.headerH ?? headerH; out.push({ key: `${s.key}:h`, top, h, header: s.header }); top += h }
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
  const pinnedRow = useMemo(() => (pinned === null ? undefined : rows.find((r) => r.items?.some((it) => itemKey(it) === pinned))?.key), [rows, pinned]) // eslint-disable-line react-hooks/exhaustive-deps
  const visible = rows.filter((r) => (r.top + r.h >= from && r.top <= to) || r.key === pinnedRow)
  useLayoutEffect(() => { if (colsRef) colsRef.current = cols }, [colsRef, cols])

  // rAF-throttled scroll tracking.
  const raf = useRef(0)
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  const place = useCallback(() => {
    const node = el.current, outer = scrollWith?.current
    if (outer && node) setScrollTop(outer.getBoundingClientRect().top - node.getBoundingClientRect().top)
    else if (node) setScrollTop(node.scrollTop)
  }, [scrollWith])
  const onScroll = useCallback(() => {
    if (raf.current) return
    raf.current = requestAnimationFrame(() => { raf.current = 0; place() })
  }, [place])
  // Not in the layout effect above: when the grid first appears, the page around it is not in its ref yet by then.
  useEffect(() => {
    const outer = scrollWith?.current
    if (!outer) return
    const both = () => { remeasure.current(); place() }
    both()
    outer.addEventListener('scroll', onScroll)
    // What lies above the grid moves it when it opens or closes, without a scroll.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(both)
    ro?.observe(outer)
    for (const c of Array.from(outer.children)) ro?.observe(c)
    return () => { outer.removeEventListener('scroll', onScroll); ro?.disconnect() }
  }, [scrollWith, onScroll, place])
  // And so does what comes or goes there.
  useEffect(() => { if (scrollWith) place() })

  return (
    <div ref={el} onScroll={scrollWith ? undefined : onScroll} role="group" aria-label={label} data-testid="photo-grid" className={scrollWith ? 'tb-grid tb-grid--inline' : 'tb-grid'} style={style}>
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
  if (src.state === 'missing') return <span data-testid="photo-missing" className="tb-thumb tb-thumb--missing">Photo missing</span>
  return (
    <span className="tb-thumb">
      {src.state === 'ready' && <img data-testid="thumb" data-id={id} src={src.value} alt={alt} draggable={false} className="tb-thumb__img" />}
    </span>
  )
}
