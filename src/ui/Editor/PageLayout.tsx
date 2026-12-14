// The Inspector's "Layout" panel: a group of plain buttons, one per layout offered for the page's photos. Each shows a
// small preview of where the photos would go and its label. Layouts are not stored, so nothing shows as current, and
// (unlike a radio group) arrow keys do nothing: Tab moves between buttons, and a click, Enter or Space applies one.
import { useId } from 'react'
import type { Book, Page } from '../../core/model'
import { LAYOUT_LABEL, layoutArea, layoutCells, layoutPhotos, layoutsFor, type LayoutId } from '../../core/layout/pageLayouts'

export interface PageLayoutProps {
  book: Book
  page: Page
  pageIndex: number
  onApply(id: LayoutId): void
}

export function PageLayout({ book, page, pageIndex, onApply }: PageLayoutProps) {
  const headingId = useId()
  if (page.kind !== 'content') return null
  const photos = layoutPhotos(page)
  const layouts = layoutsFor(photos.length)
  if (layouts.length === 0) return null
  const area = layoutArea(book, page, pageIndex)
  const ids = photos.map((p) => p.id)
  const { w, h } = book.trim
  return (
    <section className="tb-layout">
      <h3 id={headingId} className="tb-editor__section">Layout</h3>
      <div role="group" aria-labelledby={headingId} className="tb-layout__options">
        {layouts.map((id) => (
          <button key={id} type="button" className="tb-layout__option" onClick={() => onApply(id)}>
            <svg aria-hidden="true" focusable="false" viewBox={`0 0 ${w} ${h}`} className="tb-layout__preview">
              <rect x={0.5} y={0.5} width={w - 1} height={h - 1} rx={2} className="tb-layout__page" vectorEffect="non-scaling-stroke" />
              {layoutCells(id, area, photos.length, ids).map((c, i) => (
                <rect key={i} x={c.box.x} y={c.box.y} width={c.box.w} height={c.box.h} rx={2} className="tb-layout__cell"
                  transform={c.rotation ? `rotate(${c.rotation} ${c.box.x + c.box.w / 2} ${c.box.y + c.box.h / 2})` : undefined} />
              ))}
            </svg>
            <span>{LAYOUT_LABEL[id]}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
