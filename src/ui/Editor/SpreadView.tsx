// The visible spread: page 1 alone on the right, then (2,3), (4,5)… Only these pages render,
// so only their photos' thumbnails are loaded.
import type { DragEvent, Ref } from 'react'
import type { StrokeMm } from '../../core/doodle'
import type { Book, Element, Page } from '../../core/model'
import type { ApplyOptions } from '../../core/ops'
import { meets, type Placed } from '../../core/arrange'
import { isPanoramaHalf } from '../../core/layout/panorama'
import { PageView, PRINT_PREVIEW_FILTER } from '../render/PageView'
import { STICKER_MIME } from '../stickers'
import { isFinger } from '../touch'
import { DrawLayer } from './DrawLayer'
import { ElementBox, isAdding } from './ElementBox'
import { PageMarks } from './PageMarks'
import { spreadPages } from './paging'
import { canKeepShape } from './SelectionBar'
import { useLassoDrag } from './useLassoDrag'

export interface Selection { pageId: string; elId: string }
/** Everything selected: one thing, or several of one page. */
export interface Picked { pageId: string; ids: readonly string[] }

/** Draw mode: the pen, and where a finished stroke goes. */
export interface Drawing { color: string; widthMm: number; onStroke(pageId: string, s: StrokeMm): void }

export { spreadPages }

export const spreadCount = (pageCount: number): number => Math.floor(pageCount / 2) + 1

interface Props {
  book: Book
  /** Set to what the pages lie on. */
  sheet?: Ref<HTMLDivElement>
  spread: number
  scale: number
  /** Shows this page of the spread by itself (a page id). */
  only?: string | null
  showGuides: boolean
  selection: Picked | null
  /** Each press on a thing adds it to the selection or takes it out. */
  picking?: boolean
  /** The page toolbar actions apply to (outlined). */
  active?: string | null
  onSelect(s: Selection | null): void
  /** Adds a thing to the selection, or takes it out. */
  onToggle(s: Selection): void
  /** A box was drawn round things; `add`: they come to those selected. */
  onLasso(pageId: string, ids: string[], add: boolean): void
  /** A click on a page (its background or an element). */
  onPageDown?(pageId: string): void
  /** Things catch on each other while they are dragged. */
  lineUp?: boolean
  /** A finger's resize keeps the proportions of what has them to keep. */
  keepShape?: boolean
  onDropSticker(pageId: string, stickerId: string, xMm: number, yMm: number): void
  /** Set while drawing: each page gets a draw layer over its elements. */
  drawing?: Drawing | null
  /** The element whose inline editor should open now, and the call that clears the request once it has. */
  autoEdit?: string | null
  onAutoEdit?(): void
  /** Where text is typed beside the page (see ElementBox). */
  onEditText?(el: Element): void
  /** Ends typing in a writing prompt's answer `elId` (see finishAnswer). */
  onFinishAnswer?(elId: string, value: string | null, opts?: ApplyOptions): void
  /** Typing in the prompt line or answer `elId` starts or has ended (see ElementBox). */
  onTyping?(elId: string, key: string, on: boolean): void
  /** "How it will print": dim the pages (paper and content, not the selection chrome). */
  printPreview?: boolean
}

export function SpreadView({ book, sheet, spread, scale, showGuides, selection, picking = false, active = null, onSelect, onToggle, onLasso, onPageDown, onDropSticker, drawing = null, printPreview = false, only = null, autoEdit = null, onAutoEdit, onEditText, onFinishAnswer, onTyping, keepShape = false, lineUp = false }: Props) {
  const [l, r] = spreadPages(book.pages.length, spread)
  const dim = printPreview ? PRINT_PREVIEW_FILTER : undefined
  const blank = <div style={{ width: book.trim.w * scale, height: book.trim.h * scale, flex: 'none' }} />

  const isSelected = (page: Page, el: Element) => selection?.pageId === page.id && selection.ids.includes(el.id)
  const group = selection && (picking || selection.ids.length > 1) ? selection.ids : null
  const lasso = useLassoDrag(scale, onLasso)
  /** Whether something in front of it lies over it where it is now; those selected with it have come the same way. */
  const covered = (page: Page, el: Element) => (at: Placed, by: { dx: number; dy: number } | null) => page.elements.slice(page.elements.indexOf(el) + 1)
    .some((o) => meets(at, by && isSelected(page, o) ? { ...o, box: { ...o.box, x: o.box.x + by.dx, y: o.box.y + by.dy } } : o))
  const view = (page: Page) => (
    <PageView key={page.id} page={page} book={book} scale={scale} showGuides={showGuides} dim={dim} data-active={active === page.id || undefined}
      style={{ boxShadow: 'var(--tb-spread-shadow)', outline: active === page.id ? '2px solid #2f6fd6aa' : undefined }}
      overlay={<>
        <PageMarks pageId={page.id} scale={scale} />
        {drawing && <DrawLayer pageId={page.id} scale={scale} trim={book.trim} color={drawing.color} widthMm={drawing.widthMm} onStroke={drawing.onStroke} />}
      </>}
      onPointerDown={(e) => { if (e.button === 0 && !isFinger(e)) {
        const add = picking || isAdding(e)
        if (!add) onSelect(null)
        onPageDown?.(page.id)
        if (!drawing) lasso(e, page, add)
      } }}
      onDragOver={(e: DragEvent) => {
        if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes(STICKER_MIME)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }
      }}
      onDrop={(e: DragEvent<HTMLDivElement>) => {
        const id = e.dataTransfer?.getData(STICKER_MIME)
        if (!id) return
        e.preventDefault()
        const rect = e.currentTarget.getBoundingClientRect()
        onDropSticker(page.id, id, (e.clientX - rect.left) / scale, (e.clientY - rect.top) / scale)
      }}
      renderElement={(el, content) => (
        <ElementBox el={el} pageId={page.id} scale={scale}
          selected={isSelected(page, el)} group={isSelected(page, el) ? group : null} picking={picking} covered={covered(page, el)} keepShape={keepShape && canKeepShape(el)} lineUp={lineUp} drawing={!!drawing} dim={dim} autoEdit={autoEdit === el.id} onAutoEdit={onAutoEdit} onEditText={onEditText && (() => onEditText(el))}
          onSelect={() => onSelect({ pageId: page.id, elId: el.id })}
          onToggle={() => onToggle({ pageId: page.id, elId: el.id })}
          onFinishAnswer={onFinishAnswer && ((v, opts) => onFinishAnswer(el.id, v, opts))} onTyping={onTyping && ((key, on) => onTyping(el.id, key, on))}>
          {content}
        </ElementBox>
      )} />
  )

  const alone = [l, r].map((i) => (i === null ? null : book.pages[i])).find((p) => p && p.id === only)
  const hasPanorama = !alone && [l, r].some((i) => i !== null && book.pages[i].elements.some(isPanoramaHalf))

  return (
    <div ref={sheet} data-testid="spread" data-spread={spread} style={{
      display: 'flex', justifyContent: 'center', flex: 'none', width: 'max-content', margin: '0 auto', position: 'relative',
      // Half of a panorama has a box as wide as both pages: alone, it must not make room to scroll to the other.
      ...(alone?.elements.some(isPanoramaHalf) ? { overflow: 'clip' } : {}),
    }}>
      {alone ? view(alone) : <>
        {l !== null ? view(book.pages[l]) : blank}
        {r !== null ? view(book.pages[r]) : blank}
      </>}
      {hasPanorama && <div data-testid="fold-line" aria-hidden="true" style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, borderLeft: '1px dashed #2f6fd6', pointerEvents: 'none', zIndex: 2 }} />}
    </div>
  )
}
