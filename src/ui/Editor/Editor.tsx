// The book editor: sticker tray | spread | inspector, with a toolbar for spreads and adding
// elements. Keyboard (ignored while typing in a field; undo/redo live in the Workspace nav): Escape deselects, Delete/Backspace removes the selection, arrows nudge it 1 mm
// (Shift 5 mm; a burst of nudges is one undo step). Handled here against the selection, not
// element focus, so they work right after adding from the tray or toolbar.
import { Bandage, Check, ChevronLeft, ChevronRight, FileMinus2, FilePlus2, ImagePlus, Palette, Ruler, Stamp, Ticket, TriangleAlert, Type } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { PIECE_KINDS, uid, type Element, type Page, type PieceKind } from '../../core/model'
import { addElement, addUserSticker, canDeletePage, deletePage, insertPageAfter, moveElement, removeElement, setPagePaper, setPhoto, type Op } from '../../core/ops'
import { photoForPage } from '../../core/layout/diary'
import { PIECE_LABEL, newPiece } from '../../core/pieces'
import { pageSide } from '../../core/layout/spreads'
import { safeBox } from '../../core/units'
import { AssetContext, type AssetSource } from '../assets'
import { STYLES, currentCover, pickTapeColor, roleDefault, sizeFactor } from '../../core/styles'
import { installFonts } from '../render/fonts'
import { ensurePieceFonts } from '../render/pieceFonts'
import { useStickerManifest, type StickerDef } from '../stickers'
import { useBook } from '../useBook'
import { ConfirmDialog } from '../ConfirmDialog'
import { Button, IconButton } from '../kit'
import { dialogOpen, isTyping } from '../keys'
import { BookStylePanel } from './BookStylePanel'
import { Inspector } from './Inspector'
import { photoPatch } from './PagePaper'
import { PhotoPicker } from './PhotoPicker'
import { SpreadView, spreadCount, spreadPages, type Selection } from './SpreadView'
import { StickerTray } from './StickerTray'

export const STICKER_SIZE_MM = 24
const NUDGE: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

interface Props {
  assets: AssetSource
  /** Fixed px/mm (tests); otherwise the spread is fitted to the available space. */
  scale?: number
  stickers?: StickerDef[]
  /** Lets the host keep the spread across leaving and re-entering the editor. */
  initialSpread?: number
  onSpreadChange?(spread: number): void
}

/** Spread that shows page `i` (page 1 alone on spread 0, then pairs). */
const spreadOf = (i: number): number => (i <= 0 ? 0 : Math.floor((i + 1) / 2))

export function Editor({ assets, scale: fixedScale, stickers: given, initialSpread = 0, onSpreadChange }: Props) {
  const { book, apply, saveState } = useBook()
  const stickers = useStickerManifest(given)
  const [spread, setSpread] = useState(initialSpread)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [showGuides, setShowGuides] = useState(true)
  const [fitScale, setFitScale] = useState(3)
  // The page last clicked: where Add photo / Delete page act when no element is selected.
  const [activePage, setActivePage] = useState<string | null>(null)
  // 'paper': a photo as the paper of `paperPage`.
  const [picker, setPicker] = useState<'replace' | 'add' | 'paper' | null>(null)
  // The control that opened the picker ("Replace photo", "Add photo", the Photo paper or "Choose photo"): focus goes back to it on close.
  const pickerOpener = useRef<HTMLElement | null>(null)
  const paperPage = useRef<string | null>(null)
  const openPicker = (mode: 'replace' | 'add' | 'paper', opener: HTMLElement) => { pickerOpener.current = opener; setPicker(mode) }
  // The Book style panel, and the button that opened it (the toolbar's or the Inspector's): focus goes back there.
  const [bookStyle, setBookStyle] = useState(false)
  const bookStyleOpener = useRef<HTMLElement | null>(null)
  const openBookStyle = (opener: HTMLElement) => { bookStyleOpener.current = opener; setBookStyle(true) }
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; number: number } | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const scale = fixedScale ?? fitScale
  const count = spreadCount(book.pages.length)
  const cur = Math.min(spread, count - 1)

  useEffect(() => { installFonts() }, [])

  // Fit two pages plus bleed guides into the stage.
  useLayoutEffect(() => {
    if (fixedScale !== undefined || !stage.current || typeof ResizeObserver === 'undefined') return
    const el = stage.current
    const fit = () => {
      const pad = 48
      const w = (el.clientWidth - pad) / (2 * book.trim.w + 2 * book.bleed)
      const h = (el.clientHeight - pad) / (book.trim.h + 2 * book.bleed)
      setFitScale(Math.max(0.5, Math.min(w, h)))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fixedScale, book.trim.w, book.trim.h, book.bleed])

  // Drop a selection whose element no longer exists (undo, delete).
  const selected = selection && book.pages.find((p) => p.id === selection.pageId)?.elements.some((e) => e.id === selection.elId) ? selection : null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target) || dialogOpen()) return
      if (e.target instanceof Element && e.target.closest('[aria-label="Inspector"]')) return // the panel's controls own their keys
      const mod = e.ctrlKey || e.metaKey
      if (e.key === 'Escape') setSelection(null)
      else if (selected && !mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        apply(removeElement(selected.pageId, selected.elId))
        setSelection(null)
      } else if (selected && !mod && !e.altKey && Object.hasOwn(NUDGE, e.key)) {
        e.preventDefault()
        const [dx, dy] = NUDGE[e.key].map((v) => v * (e.shiftKey ? 5 : 1))
        apply(moveElement(selected.pageId, selected.elId, dx, dy), { mergeKey: `nudge:${selected.pageId}:${selected.elId}` })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [apply, selected])

  /** The page new things go on: the selected element's page if visible, else the right-hand page. */
  const targetPage = useCallback(() => {
    const [l, r] = spreadPages(book.pages.length, cur)
    for (const id of [selected?.pageId, activePage]) {
      const i = id ? book.pages.findIndex((p) => p.id === id) : -1
      if (i >= 0 && (i === l || i === r)) return book.pages[i]
    }
    const i = r ?? l
    return i === null ? null : book.pages[i]
  }, [book.pages, cur, selected, activePage])

  const add = useCallback((pageId: string, el: Element, extra?: Op) => {
    apply(extra ? (b) => addElement(pageId, el)(extra(b)) : addElement(pageId, el))
    setSelection({ pageId, elId: el.id })
  }, [apply])

  const stickerAt = (stickerId: string, cx: number, cy: number): Element =>
    ({ id: uid(), type: 'sticker', stickerId, rotation: 0, box: { x: cx - STICKER_SIZE_MM / 2, y: cy - STICKER_SIZE_MM / 2, w: STICKER_SIZE_MM, h: STICKER_SIZE_MM } })

  function addCentred(make: (cx: number, cy: number, safeW: number, page: Page) => Element, extra?: Op) {
    const page = targetPage()
    if (!page) return
    const s = safeBox(book, pageSide(book.pages.indexOf(page)))
    add(page.id, make(s.x + s.w / 2, s.y + s.h / 2, s.w, page), extra)
  }

  const addSticker = (stickerId: string, extra?: Op) => addCentred((cx, cy) => stickerAt(stickerId, cx, cy), extra)

  async function upload(file: File) {
    const s = await assets.saveUserSticker(file)
    addSticker(`user:${s.id}`, addUserSticker(s))
  }

  function go(to: number, pages = book.pages.length) {
    const n = Math.max(0, Math.min(spreadCount(pages) - 1, to))
    setSpread(n); setSelection(null); onSpreadChange?.(n)
  }

  /** A blank content page after the current spread (before the back page at the latest); shows it. */
  function addPage() {
    const [a, b] = spreadPages(book.pages.length, cur)
    const after = Math.max(a ?? -1, b ?? -1)
    const next = insertPageAfter(after)(book)
    if (next === book) return
    apply(() => next)
    const added = next.pages.findIndex((p) => !book.pages.some((q) => q.id === p.id) && p.kind === 'content')
    setActivePage(next.pages[added]?.id ?? null)
    go(spreadOf(added), next.pages.length)
  }

  function picked(photoId: string) {
    const mode = picker
    setPicker(null)
    if (mode === 'replace' && selected) apply(setPhoto(selected.pageId, selected.elId, photoId))
    else if (mode === 'paper') {
      const page = book.pages.find((p) => p.id === paperPage.current)
      if (page) apply(setPagePaper(page.id, photoPatch(page, { bgPhotoId: photoId })))
    }
    else if (mode === 'add') {
      const page = targetPage()
      if (page) add(page.id, photoForPage(book, book.pages.indexOf(page), photoId))
    }
  }

  const [l, r] = spreadPages(book.pages.length, cur)
  const label = [l, r].filter((x) => x !== null).map((x) => x! + 1).join('–')
  const target = targetPage()
  const targetNo = target ? book.pages.indexOf(target) + 1 : 0
  const fixed = !target || !canDeletePage(book, target.id)
  const selectedPhoto = selected && book.pages.find((p) => p.id === selected.pageId)?.elements.find((e) => e.id === selected.elId)

  return (
    <AssetContext.Provider value={assets}>
      <div data-testid="editor" data-pages={book.pages.length} className="tb-editor">
        <div role="toolbar" aria-label="Editor" className="tb-editor__bar">
          <div role="group" aria-label="Spreads" className="tb-editor__group">
            <IconButton size="sm" label="Previous spread" icon={<ChevronLeft />} onClick={() => go(cur - 1)} disabled={cur === 0} />
            <span data-testid="spread-label" className="tb-editor__spread">Pages {label} <span className="tb-muted">· {cur + 1}/{count}</span></span>
            <IconButton size="sm" label="Next spread" icon={<ChevronRight />} onClick={() => go(cur + 1)} disabled={cur >= count - 1} />
          </div>
          <div role="group" aria-label="Add to the page" className="tb-editor__group">
            <Button size="sm" variant="ghost" icon={<Type />} onClick={() => addCentred((cx, cy, w) => {
              const bw = Math.min(80, w)
              const { font, color } = roleDefault(book.theme, currentCover(book), null, false)
              return { id: uid(), type: 'text', box: { x: cx - bw / 2, y: cy - 6, w: bw, h: 12 }, rotation: 0, text: 'Dear diary…', font, sizePt: 22 * sizeFactor(null, font), color, align: 'center' }
            })}>Add text</Button>
            <Button size="sm" variant="ghost" icon={<Stamp />} onClick={() => addCentred((cx, cy) =>
              ({ id: uid(), type: 'stamp', box: { x: cx - 18, y: cy - 8, w: 36, h: 16 }, rotation: -4, lines: ['VISITED', new Date().getFullYear().toString()], color: STYLES[book.theme].stamp[0] }))}>Add stamp</Button>
            <AddPieceMenu onOpen={() => ensurePieceFonts(book.theme)}
              onChoose={(kind) => addCentred((x, y, _w, page) => newPiece(kind, book, page, { x, y }))} />
            <Button size="sm" variant="ghost" icon={<Bandage />} onClick={() => addCentred((cx, cy) => {
              const id = uid()
              return { id, type: 'tape', box: { x: cx - 18, y: cy - 3.5, w: 36, h: 7 }, rotation: -6, color: pickTapeColor(book.theme, id) }
            })}>Add tape</Button>
            <Button size="sm" variant="ghost" icon={<ImagePlus />} onClick={(e) => openPicker('add', e.currentTarget)} disabled={!target}
              title={target ? `Add a photo to page ${targetNo}` : undefined}>Add photo</Button>
          </div>
          <div role="group" aria-label="Pages" className="tb-editor__group">
            <Button size="sm" variant="ghost" icon={<FilePlus2 />} onClick={addPage} title="Add a blank page after these pages">Add page</Button>
            <Button size="sm" variant="ghost" icon={<FileMinus2 />} disabled={fixed} onClick={() => target && setConfirmDelete({ id: target.id, number: targetNo })}
              title={!fixed ? `Delete page ${targetNo} (click a page to choose it)` : target?.kind === 'notes'
                ? 'Blank notes pages at the end keep the book a multiple of 4 pages' : 'The cover, crew, dedication and back pages stay in the book'}>Delete page</Button>
          </div>
          <div className="tb-editor__group">
            <Button size="sm" variant="ghost" icon={<Palette />} onClick={(e) => openBookStyle(e.currentTarget)}>Book style</Button>
          </div>
          <div className="tb-editor__group">
            <label className="tb-editor__toggle">
              <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} />
              <Ruler aria-hidden="true" className="tb-icon" /> Guides
            </label>
          </div>
          <span data-testid="save-status" data-state={saveState} className="tb-editor__save">
            {saveState === 'saved' ? <><Check aria-hidden="true" className="tb-icon" />Autosaved in this browser</>
              : saveState === 'error' ? <><TriangleAlert aria-hidden="true" className="tb-icon" />Autosave failed</>
              : 'Saving in this browser…'}
          </span>
        </div>
        <div className="tb-editor__body">
          <StickerTray stickers={stickers} userStickers={book.userStickers} onAdd={(id) => addSticker(id)} onUpload={upload} />
          <div ref={stage} className="tb-editor__stage">
            <SpreadView book={book} spread={cur} scale={scale} showGuides={showGuides} selection={selected} active={target?.id ?? null}
              onSelect={(s) => { setSelection(s); if (s) setActivePage(s.pageId) }} onPageDown={setActivePage}
              onDropSticker={(pageId, id, x, y) => add(pageId, stickerAt(id, x, y))} />
          </div>
          <Inspector selection={selected} onReplacePhoto={(opener) => openPicker('replace', opener)}
            page={target} pageNumber={targetNo} onOpenBookStyle={openBookStyle}
            onChoosePaperPhoto={(opener) => { if (target) { paperPage.current = target.id; openPicker('paper', opener) } }} onDelete={() => {
            if (!selected) return
            apply(removeElement(selected.pageId, selected.elId))
            setSelection(null)
          }} />
        </div>
        {picker && (
          <PhotoPicker photos={book.photos} current={picker === 'replace' && selectedPhoto?.type === 'photo' ? selectedPhoto.photoId
              : picker === 'paper' ? book.pages.find((p) => p.id === paperPage.current)?.bgPhotoId : undefined}
            onPick={picked} onCancel={() => setPicker(null)} returnFocusTo={pickerOpener} />
        )}
        {bookStyle && <BookStylePanel onClose={() => setBookStyle(false)} returnFocusTo={bookStyleOpener} />}
        {confirmDelete && (
          <ConfirmDialog title={`Delete page ${confirmDelete.number}?`} confirmLabel="Delete page"
            message={`Page ${confirmDelete.number} and everything on it is removed. The book stays a multiple of 4 pages (blank notes pages are added or dropped at the end). You can undo it.`}
            onCancel={() => setConfirmDelete(null)}
            onConfirm={() => {
              const id = confirmDelete.id
              setConfirmDelete(null); setSelection(null); setActivePage(null)
              apply(deletePage(id))
            }} />
        )}
      </div>
    </AssetContext.Provider>
  )
}


/**
 * The Add piece menu button (ARIA menu button pattern): Enter, Space, a click or Arrow Down opens it with the first
 * item focused (Arrow Up: the last); arrows, Home and End move, Enter or Space chooses, Escape closes. Focus goes
 * back to the button. Keys pressed in the menu stay there, so they never nudge or deselect the element.
 */
function AddPieceMenu({ onOpen, onChoose }: { onOpen(): void; onChoose(kind: PieceKind): void }) {
  const [open, setOpen] = useState<number | null>(null) // the item to focus on opening
  const button = useRef<HTMLButtonElement>(null)
  const items = useRef<(HTMLDivElement | null)[]>([])
  const menuId = useId(), buttonId = useId()

  useEffect(() => { if (open !== null) items.current[open]?.focus() }, [open])
  useEffect(() => {
    if (open === null) return
    const away = (e: PointerEvent) => {
      const t = e.target as Node
      if (!button.current?.contains(t) && !document.getElementById(menuId)?.contains(t)) setOpen(null)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open, menuId])

  const show = (at: number) => { onOpen(); setOpen(at) }
  const close = () => { setOpen(null); button.current?.focus() }
  const choose = (kind: PieceKind) => { close(); onChoose(kind) }

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>, i: number) => {
    e.stopPropagation()
    const n = PIECE_KINDS.length
    const to = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null
    if (to !== null) { e.preventDefault(); items.current[to]?.focus() }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(PIECE_KINDS[i]) }
    else if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'Tab') setOpen(null)
  }

  return (
    <div className="tb-menu">
      <Button ref={button} id={buttonId} size="sm" variant="ghost" icon={<Ticket />}
        aria-haspopup="menu" aria-expanded={open !== null} aria-controls={open !== null ? menuId : undefined}
        onClick={() => (open === null ? show(0) : setOpen(null))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); show(e.key === 'ArrowDown' ? 0 : PIECE_KINDS.length - 1) }
        }}>Add piece</Button>
      {open !== null && (
        <div id={menuId} role="menu" aria-labelledby={buttonId} className="tb-menu__list">
          {PIECE_KINDS.map((kind, i) => (
            <div key={kind} role="menuitem" tabIndex={-1} className="tb-menu__item"
              ref={(el) => { items.current[i] = el }}
              onClick={() => choose(kind)} onKeyDown={(e) => onMenuKey(e, i)}>{PIECE_LABEL[kind]}</div>
          ))}
        </div>
      )}
    </div>
  )
}
