// The book editor: sticker tray | spread | inspector, with a toolbar for spreads and adding
// elements, and Draw mode (a Drawing bar, and a draw layer over each page; see DrawLayer). Draw mode ends on Done,
// Draw again, Escape, changing spread or using any other toolbar button.
// Keyboard (ignored while typing in a field; undo/redo live in the Workspace nav): Escape ends draw mode or else deselects, Delete/Backspace removes the selection, arrows nudge it 1 mm
// (Shift 5 mm; a burst of nudges is one undo step), Ctrl/Cmd+B and I make the selected text bold and italic (also while its words are typed). Handled here against the selection, not
// element focus, so they work right after adding from the tray or toolbar.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { PIECE_KINDS, uid, type Book, type Element, type Page } from '../../core/model'
import type { MediaItem } from '../../core/media'
import { moveElements } from '../../core/arrange'
import type { Clip } from '../../core/clipboard'
import { isPanoramaHalf } from '../../core/layout/panorama'
import { addElement, addUserSticker, canDeletePage, deletePage, insertPageAfter, setPagePaper, setPhoto, toggleTextLook, type ApplyOptions, type Op } from '../../core/ops'
import type { CoverSide } from '../../core/layout/coverLayout'
import { photoForPage } from '../../core/layout/diary'
import { SPECIAL_LABEL, insertSpecial, specialDisabled, specialHint, type SpecialKind } from '../../core/layout/specialPages'
import { PIECE_LABEL, newPiece } from '../../core/pieces'
import { addPrompt, dayPrompts, findElement, finishAnswer, relayWriting } from '../../core/prompts'
import { newQrEl } from '../../core/qrCode'
import { langOf, type Said } from '../../core/lang'
import { sameBook } from '../../core/serialize'
import { rendered } from '../../core/language'
import { pageSide, spreadOf } from '../../core/layout/spreads'
import { safeBox } from '../../core/units'
import { PEN_WIDTHS, commitStroke, type StrokeMm } from '../../core/doodle'
import { useArrangement } from '../arrangement'
import { Drawer } from '../kit'
import { AssetContext, type AssetSource } from '../assets'
import { STYLES, coverChoice, pickTapeColor, roleDefault, sizeFactor } from '../../core/styles'
import { installFonts } from '../render/fonts'
import { TOO_MANY_PAGES, changesLetters, loadWritingFonts, relaid, withItsFonts, writingMeasure } from '../measureWriting'
import { ensurePieceFonts } from '../render/pieceFonts'
import { isFinger, useTouch } from '../touch'
import { useStickerManifest, type StickerDef } from '../stickers'
import { useBook } from '../useBook'
import { useKeyboardInset } from '../useKeyboardInset'
import { useStageGestures, type Point } from './useStageGestures'
import { ZoomButtons } from './ZoomButtons'
import { ConfirmDialog } from '../ConfirmDialog'
import { PagesView } from '../PagesView'
import { dialogOpen, isTyping, letterOf, lookKey } from '../keys'
import type { EditorActions, EditorView } from './actions'
import { ArrangeFields } from './ArrangeFields'
import { BookStylePanel } from './BookStylePanel'
import { DrawBar, penHex, type PenWidthId } from './DrawBar'
import { CompactBar, PageTurner, isAboutElement, type DrawerId } from './CompactBar'
import { AddDrawer, MoreDrawer, PageDrawer } from './CompactDrawers'
import { isDragging } from './dragStore'
import { CANCEL } from './gestures'
import { EditorToolbar, SaveState } from './EditorToolbar'
import { ALWAYS_BOLD, Inspector, PagePanel } from './Inspector'
import { lineUpOn, setLineUpOn } from './lineUp'
import { stepPage, type Show } from './paging'
import { photoPatch } from './PagePaper'
import { NEW_DIARY, PasteDiary, addedLine, type DiaryDraft } from './PasteDiary'
import { PhotoPicker } from './PhotoPicker'
import { PromptDialog } from './PromptDialog'
import { QrForm } from './QrForm'
import { SelectionBar, selectionActions, textLabel } from './SelectionBar'
import { TouchBar } from './TouchBar'
import { SeveralBar } from './SeveralBar'
import { SpreadView, spreadCount, spreadPages, type Picked, type Selection } from './SpreadView'
import { StickerTray } from './StickerTray'
import { SaidLine } from './SaidLine'
import { WIDE_ALONE, useArrange, useSaid } from './useArrange'

export const STICKER_SIZE_MM = 24
/** Room (px) kept around the pages on each side; in step with .tb-editor__stage. */
const STAGE_PAD = { small: 8, other: 24 }
const NUDGE: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

interface Props {
  /** What was copied or cut in this trip, for a host that keeps it while other screens are shown. */
  clip?: Clip | null
  onClip?(c: Clip): void
  /** What was pasted in as a diary and chosen about it, likewise. */
  diary?: RefObject<DiaryDraft>
  assets: AssetSource
  /** Fixed px/mm (tests); otherwise the spread is fitted to the available space. */
  scale?: number
  stickers?: StickerDef[]
  /** The trip's media (Best moments picks its photos from them). */
  items?: MediaItem[]
  /** Lets the host keep the spread across leaving and re-entering the editor. */
  initialSpread?: number
  onSpreadChange?(spread: number): void
  /** The page (its index) last used, for a host that comes back to one page rather than to a spread. */
  initialPage?: number
  onPageChange?(index: number): void
  /** The page (and element, if any) to start on, from the print check's "Show me"; read once, on mount. */
  initialSelection?: { pageId: string; elId: string | null } | null
}

const DRAWER_TITLE: Record<DrawerId, (page: number) => string> = {
  add: (n) => `Add to page ${n}`, stickers: () => 'Stickers', page: (n) => `Page ${n}`, more: () => 'More', text: () => 'Text', look: () => 'Look', crop: () => 'Crop', arrange: () => 'Arrange',
}
const SPECIAL_KINDS: SpecialKind[] = ['stats', 'packing', 'moments', 'awards', 'map']
const NO_ITEMS: MediaItem[] = []

export function Editor({ clip: givenClip, onClip, diary: givenDiary, assets, scale: fixedScale, stickers: given, items = NO_ITEMS, initialSpread = 0, onSpreadChange, initialPage, onPageChange, initialSelection = null }: Props) {
  const { book, apply, saveState } = useBook()
  const { size, sideways } = useArrangement()
  const stickers = useStickerManifest(given)
  const [spread, setSpread] = useState(initialSpread)
  const [chosen, setChosen] = useState<Picked | null>(
    initialSelection?.elId ? { pageId: initialSelection.pageId, ids: [initialSelection.elId] } : null)
  // The selection as last set, before React renders it: an answer's blur commit runs in the same event as the press
  // elsewhere that changed it (see applyTo).
  const chosenRef = useRef(chosen)
  const pick = useCallback((p: Picked | null) => { const now = p?.ids.length ? p : null; chosenRef.current = now; setChosen(now)
    // What the browser had marked before is not what Ctrl + C is about now.
    if (now && !isTyping(document.activeElement)) window.getSelection()?.removeAllRanges()
  }, [])
  const setSelection = useCallback((s: Selection | null) => pick(s && { pageId: s.pageId, ids: [s.elId] }), [pick])
  // "Select several": each tap or click adds a thing or takes it out.
  const [picking, setPicking] = useState(false)
  const letGo = useCallback(() => { setPicking(false); pick(null) }, [pick])
  const [showGuides, setShowGuides] = useState(true)
  const [lineUp, setLineUp] = useState(lineUpOn)
  const [printPreview, setPrintPreview] = useState(false) // screen only: not saved, not an op
  const [fitScale, setFitScale] = useState(3)
  // The page last clicked: where Add photo / Delete page act when no element is selected.
  const [activePage, setActivePage] = useState<string | null>(initialSelection?.pageId ?? book.pages[initialPage ?? -1]?.id ?? null)
  // Phones show one page at a time held upright, and both sideways; the owner can change either while the editor is open.
  const [showOn, setShowOn] = useState<{ upright: Show; sideways: Show }>({ upright: 'one', sideways: 'both' })
  const show: Show = size === 'small' ? showOn[sideways ? 'sideways' : 'upright'] : 'both'
  // 'paper': a photo as the paper of `paperPage`.
  const [picker, setPicker] = useState<'replace' | 'add' | 'paper' | null>(null)
  // The control that opened the picker ("Replace photo", "Add photo", the Photo paper or "Choose photo"): focus goes back to it on close.
  const pickerOpener = useRef<HTMLElement | null>(null)
  const paperPage = useRef<string | null>(null)
  const openPicker = (mode: 'replace' | 'add' | 'paper', opener: HTMLElement) => { pickerOpener.current = opener; setPicker(mode) }
  // The Book style panel, the cover it was opened for (from the Inspector, whose page is in view), and the button that
  // opened it (the toolbar's or the Inspector's): focus goes back there.
  const [bookStyle, setBookStyle] = useState<{ at: CoverSide | null; inView: CoverSide } | null>(null)
  const bookStyleOpener = useRef<HTMLElement | null>(null)
  const [qrForm, setQrForm] = useState(false)
  // What opened the QR code form, the list of prompts, the window for a diary or the view of all pages.
  const formOpener = useRef<HTMLElement | null>(null)
  // The view of all pages, and the page it was opened from.
  const [allPages, setAllPages] = useState<{ from: string | null } | null>(null)
  const [promptsOpen, setPromptsOpen] = useState(false)
  // Pasting in a diary: the window, and what was pasted and chosen in it.
  const [pasting, setPasting] = useState(false)
  const ownDiary = useRef(NEW_DIARY), diary = givenDiary ?? ownDiary
  // The answer whose inline editor should open (set when a prompt is chosen; cleared by its ElementBox).
  const [autoEdit, setAutoEdit] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; number: number } | null>(null)
  // Draw mode, and the pen (kept while the editor is open). `doodleFor`: the doodle each page's strokes go into
  // this draw session.
  const [drawing, setDrawing] = useState(false)
  const [penColor, setPenColor] = useState('Ink')
  const [penWidth, setPenWidth] = useState<PenWidthId>('medium')
  const doodleFor = useRef(new Map<string, string>())
  const drawButton = useRef<HTMLButtonElement>(null)
  /** Ends draw mode; focus inside the Drawing bar (which goes away) moves to the Draw button rather than the page body. */
  function stopDrawing() {
    if (document.activeElement?.closest('[role="toolbar"][aria-label="Drawing"]')) {
      if (drawButton.current) drawButton.current.focus()
      else takeFocus.current = true // the bar that comes back takes it
    }
    setDrawing(false)
  }
  function toggleDrawing() {
    if (drawing) { stopDrawing(); return }
    letGo()
    doodleFor.current = new Map()
    setDrawing(true)
  }
  /** One drawn stroke as one edit; it joins this session's doodle on the page, or starts one. It is built from the
   * book as it is when applied (History runs the op at once), not as last rendered, so an edit in between is kept. */
  function onStroke(pageId: string, s: StrokeMm) {
    let used: string | null = null
    apply((b) => {
      const r = commitStroke(b, pageId, doodleFor.current.get(pageId) ?? null, uid(), s)
      if (r.book !== b) used = r.doodleId
      return r.book // the same book is a no-op: no undo step
    })
    if (used !== null) doodleFor.current.set(pageId, used)
  }
  const stage = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), main = useRef<HTMLDivElement>(null)
  // Phones and tablets: the drawer that is open, and the bar's button that opened it.
  const compact = size !== 'wide'
  const [drawer, setDrawer] = useState<DrawerId | null>(null)
  const drawerOpener = useRef<HTMLElement | null>(null)
  const [keepShape, setKeepShape] = useState(true) // for a finger, which has no Shift
  const takeFocus = useRef(false)
  // The element whose words are to be typed in as soon as its drawer opens.
  const typeInto = useRef<string | null>(null)
  const covered = useKeyboardInset()
  const inset = compact ? covered : 0
  useEffect(() => { if (!compact) setDrawer(null) }, [compact])
  // How far the pages are zoomed in on, over fitting them. Kept neither in the book nor from page to page.
  const [zoom, setZoom] = useState(1)
  const fitted = fixedScale ?? fitScale
  const scale = fitted * zoom, zoomed = zoom > 1
  const count = spreadCount(book.pages.length)
  // Where one page is shown and it is deleted or undone away, the page that has its place now is shown.
  const lastShown = useRef<number | null>(null)
  const inItsPlace = show === 'one' && lastShown.current !== null && !book.pages.some((p) => p.id === activePage) ? Math.min(lastShown.current, book.pages.length - 1) : null
  const cur = inItsPlace !== null ? spreadOf(inItsPlace) : Math.min(spread, count - 1)

  useEffect(() => { installFonts() }, [])
  // Writing is measured with its fonts, so they are fetched before any is on screen.
  useEffect(() => { void loadWritingFonts(book) }, [book.pages, book.theme]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fit the page or the two pages, plus bleed guides, into the stage.
  useLayoutEffect(() => {
    if (fixedScale !== undefined || !stage.current || !main.current || typeof ResizeObserver === 'undefined') return
    // The height without a drawer: one that comes from the bottom covers part of the page, which then scrolls, but does
    // not make it smaller.
    const el = stage.current, whole = main.current // `inset`: nor does the keyboard
    const fit = () => {
      const pad = 2 * (size === 'small' ? STAGE_PAD.small : STAGE_PAD.other)
      // Zoomed in, a scrollbar must not count: the page would shrink for it, which takes it away, and grow again.
      const w = ((zoomed ? el.offsetWidth : el.clientWidth) - pad) / ((show === 'one' ? 1 : 2) * book.trim.w + 2 * book.bleed)
      const h = (whole.clientHeight + inset - pad) / (book.trim.h + 2 * book.bleed)
      setFitScale(Math.max(0.5, Math.min(w, h)))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el); ro.observe(whole)
    return () => ro.disconnect()
  }, [fixedScale, book.trim.w, book.trim.h, book.bleed, show, size, inset, zoomed])

  // A page in another arrangement is looked at anew.
  useEffect(() => { window.dispatchEvent(new Event(CANCEL)); setZoom(1) }, [size, sideways, show])
  // A laptop's own bar for a finger comes once one has touched the book, and goes, with its zoom, when the mouse is used.
  const touch = useTouch()
  const [fingerOnBook, setFingerOnBook] = useState(false)
  const fingerBar = !compact && touch && fingerOnBook
  useEffect(() => { if (!touch) { setFingerOnBook(false); if (!compact) setZoom(1) } }, [touch, compact])
  // The point of the pages (in shares of them) to be found at `to` once they are laid out as zoomed.
  const anchor = useRef<{ u: number; v: number; to: Point } | null>(null)
  function zoomTo(z: number, from?: Point, to = from) {
    const box = stage.current, pages = sheet.current
    if (box && pages) {
      const b = box.getBoundingClientRect(), p = pages.getBoundingClientRect(), centre = { x: b.left + b.width / 2, y: b.top + b.height / 2 }
      const e = box.querySelector('[data-testid="el"][data-selected]')?.getBoundingClientRect()
      const thing = e && { x: e.left + e.width / 2, y: e.top + e.height / 2 }
      const at = from ?? (thing && thing.x > b.left && thing.x < b.right && thing.y > b.top && thing.y < b.bottom ? thing : centre)
      anchor.current = { u: (at.x - p.left) / p.width, v: (at.y - p.top) / p.height, to: to ?? at }
      if (z === zoom) keepAnchor()
    }
    setZoom(z)
  }
  function keepAnchor() {
    const a = anchor.current, box = stage.current, p = sheet.current?.getBoundingClientRect()
    anchor.current = null
    if (!a || !box || !p) return
    box.scrollLeft += p.left + a.u * p.width - a.to.x
    box.scrollTop += p.top + a.v * p.height - a.to.y
  }
  useLayoutEffect(keepAnchor, [zoom])

  /** Scrolls the stage so that the selected element is seen beside the drawer; `ifHidden`: only when next to none of it is. */
  const showSelected = useCallback((ifHidden = false) => {
    const box = stage.current, el = box?.querySelector('[data-testid="el"][data-selected]')
    if (!box || !el) return
    const b = box.getBoundingClientRect(), all = el.getBoundingClientRect(), page = (el.closest('[data-testid="page"]') ?? el).getBoundingClientRect()
    // The part of it on its page: half of a panorama reaches over the other page too.
    const left = Math.max(all.left, page.left), top = Math.max(all.top, page.top)
    const e = { left, top, width: Math.min(all.right, page.right) - left, height: Math.min(all.bottom, page.bottom) - top }
    const seen = (a: number, b0: number, c: number, d: number) => Math.min(a + b0, c + d) - Math.max(a, c)
    if (ifHidden && seen(e.left, e.width, b.left, b.width) >= Math.min(44, e.width) && seen(e.top, e.height, b.top, b.height) >= Math.min(44, e.height)) return
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    box.scrollTo?.({ top: box.scrollTop + e.top + e.height / 2 - b.top - b.height / 2, left: box.scrollLeft + e.left + e.width / 2 - b.left - b.width / 2, behavior: calm ? 'auto' : 'smooth' })
  }, [])
  useEffect(() => { if (compact && drawer) showSelected() }, [compact, drawer, chosen, inset, sideways, fitted, showSelected])
  // What is added goes on the middle of the page, which may be far from the part zoomed in on.
  useEffect(() => { if (zoom > 1 && !picking && chosen?.ids.length === 1) showSelected(true) }, [chosen, showSelected]) // eslint-disable-line react-hooks/exhaustive-deps

  // Those of the selected that still exist (undo, delete).
  const picked = useMemo(() => {
    const on = chosen && book.pages.find((p) => p.id === chosen.pageId)?.elements
    const ids = chosen?.ids.filter((id) => on?.some((e) => e.id === id)) ?? []
    return !chosen || !ids.length ? null : ids.length === chosen.ids.length ? chosen : { ...chosen, ids }
  }, [chosen, book.pages])
  /** Several are selected, or are being chosen: what is about one thing is not for them. */
  const many = picking || (picked?.ids.length ?? 0) > 1
  const selected = useMemo(() => (picked && !many ? { pageId: picked.pageId, elId: picked.ids[0] } : null), [picked, many])

  /** The page new things go on: the selected element's page if visible, else the right-hand page. */
  const targetPage = useCallback(() => {
    const [l, r] = spreadPages(book.pages.length, cur)
    for (const id of [picked?.pageId, activePage]) {
      const i = id ? book.pages.findIndex((p) => p.id === id) : -1
      if (i >= 0 && (i === l || i === r)) return book.pages[i]
    }
    const i = inItsPlace ?? r ?? l
    return i === null ? null : book.pages[i]
  }, [book.pages, cur, picked, activePage, inItsPlace])

  const target = targetPage()
  const [said, say] = useSaid()
  const [ownClip, setOwnClip] = useState<Clip | null>(null)
  /** The things chosen by what was done with the selected ones; none is left after Delete and Cut, whose buttons then go. */
  const pickDone = (p: Picked | null) => {
    if (!p && document.activeElement?.closest('.tb-drawer, .tb-bar')) takeFocus.current = true // for the bar there is then
    pick(p)
  }
  const arrange = useArrange({ picked, target, onPick: pickDone, clip: onClip ? givenClip ?? null : ownClip, onClip: onClip ?? setOwnClip, say })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const look = lookKey(e)
      if (look && selected && !e.defaultPrevented && !dialogOpen()) {
        const el = book.pages.find((p) => p.id === selected.pageId)?.elements.find((x) => x.id === selected.elId)
        // A field that is not about this text, such as one in the header, keeps its keys.
        const field = isTyping(e.target) ? e.target : null, own = !field || field.closest('[aria-label="Inspector"], .tb-drawer') || field.closest<HTMLElement>('[data-testid="el"]')?.dataset.id === selected.elId
        if (el?.type === 'text' && own) {
          e.preventDefault()
          if (e.repeat || isDragging()) return
          if (look === 'bold' && el.font === 'amatic') say(ALWAYS_BOLD)
          else changeLetters(el.id, (pageId) => toggleTextLook(pageId, el.id, look))
          return
        }
      }
      if (e.defaultPrevented || isTyping(e.target) || dialogOpen()) return
      if (e.key === 'Escape' && drawing) { stopDrawing(); return }
      if (e.key === 'Escape' && isDragging()) { window.dispatchEvent(new Event(CANCEL)); return }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !drawing) {
        const k = letterOf(e), marked = window.getSelection()
        const act = k === 'a' ? arrange.all : k === 'v' ? arrange.paste
          // Marked words are copied by the browser.
          : (k === 'c' || k === 'x') && picked && (!marked || marked.isCollapsed || !marked.toString()) ? (k === 'c' ? arrange.copy : arrange.cut) : null
        if (act) { e.preventDefault(); if (k === 'a') marked?.removeAllRanges(); if (!e.repeat && !isDragging()) act(); return }
      }
      // The panel's controls own their keys, but for the buttons that do something with the selected things.
      if (e.target instanceof Element && e.target.closest('[aria-label="Inspector"], .tb-drawer') && !e.target.closest('[aria-label="Inspector"] .tb-arrange')) return
      const mod = e.ctrlKey || e.metaKey
      if (e.key === 'Escape') letGo()
      else if (picked && !mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        arrange.remove()
      } else if (picked && !mod && !e.altKey && Object.hasOwn(NUDGE, e.key)) {
        e.preventDefault()
        const [dx, dy] = NUDGE[e.key].map((v) => v * (e.shiftKey ? 5 : 1))
        apply(moveElements(picked.pageId, picked.ids, dx, dy), { mergeKey: `nudge:${picked.pageId}:${picked.ids.join(' ')}` }) // a panorama half is locked in place
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const add = useCallback((pageId: string, el: Element, extra?: Op) => {
    setDrawing(false); setPicking(false)
    apply(extra ? (b) => addElement(pageId, el)(extra(b)) : addElement(pageId, el))
    setSelection({ pageId, elId: el.id })
  }, [apply])

  const stickerAt = (stickerId: string, cx: number, cy: number): Element =>
    ({ id: uid(), type: 'sticker', stickerId, rotation: 0, box: { x: cx - STICKER_SIZE_MM / 2, y: cy - STICKER_SIZE_MM / 2, w: STICKER_SIZE_MM, h: STICKER_SIZE_MM } })

  function addCentred(make: (cx: number, cy: number, safeW: number, page: Page) => Element, extra?: Op) {
    setDrawing(false)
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

  /** Ends typing on the page as leaving the field does. A finger's swipe or tap, and some browsers' buttons, do not take the focus from it. */
  const endTyping = () => { if (isTyping(document.activeElement) && stage.current?.contains(document.activeElement)) document.activeElement.blur() }

  function go(to: number, pages = book.pages.length) {
    endTyping()
    const n = Math.max(0, Math.min(spreadCount(pages) - 1, to))
    setSpread(n); letGo(); setDrawing(false); setZoom(1); onSpreadChange?.(n)
  }

  function openBookStyle(opener: HTMLElement, atSection: boolean) {
    const inView: CoverSide = targetPage()?.kind === 'back' ? 'back' : 'front'
    bookStyleOpener.current = opener
    setBookStyle({ at: atSection ? inView : null, inView })
  }
  /** Turns to a cover, so that a change made to it in Book style is seen. */
  function showCover(side: CoverSide) {
    const i = book.pages.findIndex((p) => p.kind === (side === 'back' ? 'back' : 'cover'))
    if (i < 0) return
    if (spreadOf(i) !== cur) go(spreadOf(i))
    setActivePage(book.pages[i].id)
  }

  /** To a page by its id, wherever it is now. */
  function goToPage(id: string | null) {
    const i = book.pages.findIndex((p) => p.id === id)
    if (i < 0) return
    go(spreadOf(i))
    setActivePage(id)
  }

  /** Insert pages after the current spread (before the back page at the latest) with `make`; shows the first new one. */
  function insertAfterSpread(make: (after: number) => Op) {
    const [a, b] = spreadPages(book.pages.length, cur)
    const next = make(Math.max(a ?? -1, b ?? -1))(book)
    if (next === book) return
    apply(() => next)
    const added = next.pages.findIndex((p) => !book.pages.some((q) => q.id === p.id) && p.kind === 'content')
    setActivePage(next.pages[added]?.id ?? null)
    go(spreadOf(added), next.pages.length)
  }

  /** A blank content page after the current spread; shows it. */
  const addPage = () => { stopDrawing(); insertAfterSpread(insertPageAfter) }
  /** A special page (or pages, for a long crew) after the current spread; shows the first. */
  const addSpecial = (kind: SpecialKind) => { stopDrawing(); insertAfterSpread((after) => insertSpecial(kind, after, items)) }
  // Checking the route map cleans every picked photo's GPS, so the menu is worked out only when what it reads changes.
  // specialDisabled reads only the book's picks, camera offsets and crew.
  const specialItems = useMemo(() => SPECIAL_KINDS.map((kind) => ({
    key: kind, label: SPECIAL_LABEL[kind], disabled: specialDisabled(kind, book, items), hint: specialHint(kind),
  })), [book.picks, book.cameraOffsetsMin, book.crew, book.keepHome, items]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Adds the prompt to the target page's day, shows the page holding its answer and opens the answer for typing. */
  function writePrompt(day: number, prompt: string) {
    stopDrawing()
    const ids = { block: uid(), prompt: uid(), answer: uid() }
    // Worked out once: a page it makes gets an id of its own each time.
    const next = addPrompt(day, prompt, ids, writingMeasure(book))(book)
    if (next === book) return
    apply(() => next)
    const found = findElement(next, ids.answer)
    if (!found) return
    const at = next.pages.findIndex((p) => p.id === found.pageId)
    setActivePage(found.pageId)
    go(spreadOf(at), next.pages.length)
    setSelection({ pageId: found.pageId, elId: ids.answer })
    setAutoEdit(ids.answer)
  }

  /** Adds a pasted diary (the book worked out in its window) and shows the first page that got words. */
  function diaryAdded(next: Book, first: string, parts: number) {
    setPasting(false)
    apply(() => next)
    go(spreadOf(next.pages.findIndex((p) => p.id === first)), next.pages.length)
    setActivePage(first)
    say(addedLine(parts))
  }

  /** Applies what may take a text to another page or away. While the text is still the selection, the selection follows
   * it to the page it is on now, or goes when it does. Typing ends on blur, after a press elsewhere may already have
   * selected something else (or nothing), and that choice is kept. */
  function applyTo(elId: string, op: Op, opts?: ApplyOptions) {
    let at: string | null = null
    apply((b) => {
      const out = op(b)
      at = findElement(out, elId)?.pageId ?? null
      return out
    }, opts)
    const where: string | null = at, now = chosenRef.current
    if (now?.ids.length !== 1 || now.ids[0] !== elId) return
    if (where !== now.pageId) setSelection(where === null ? null : { pageId: where, elId })
    if (where !== null) setActivePage(where)
  }

  // The prompt line or answer whose words are being typed, on its page, in the Inspector or in the drawer: the key that
  // makes one undo step of it all, and the book as it was. Its page is laid out when that ends, not under the person's
  // hands, so new letters meanwhile leave it `loose`. `laid`: the book as Ctrl/Cmd+Enter laid it out meanwhile.
  const typed = useRef<{ elId: string; key: string; start: Book; laid?: Book; loose?: boolean } | null>(null)
  function onTyping(elId: string, key: string, on: boolean) {
    if (on) { typed.current = { elId, key, start: book }; return }
    if (typed.current?.key !== key) return // the next has begun
    if (typed.current.loose) finishWriting(elId)
    typed.current = null
  }

  /** Changes how a text looks. With other letters writing takes other room, and is laid out again. */
  function changeLetters(elId: string, change: (pageId: string) => Op) {
    const op: Op = (b) => { const at = findElement(b, elId); return at ? change(at.pageId)(b) : b }
    const typing = () => (typed.current?.elId === elId ? typed.current : null), then = typing()
    const make = () => {
      const w = typing(), step = w ?? then // the typing may have ended while the font was on its way; it is one step with it all the same
      applyTo(elId, (b) => {
        const laid = relaid(op, () => say(TOO_MANY_PAGES))(b)
        if (!w || laid === b) return laid
        w.loose = true
        return op(b)
      }, step ? { mergeKey: step.key, gesture: true } : undefined)
    }
    // Other texts, and a slant or an alignment, have nothing to wait for.
    if (changesLetters(book, op)) withItsFonts(book, op, make, then?.start)
    else make()
  }

  /** Ends typing in an answer with its words, or `null` where they were not changed; without a value it only lays out what new letters left loose. */
  function finishWriting(elId: string, value?: string | null, opts?: ApplyOptions) {
    const w = typed.current?.elId === elId ? typed.current : null, loose = !!w?.loose
    if (w) w.loose = false
    const textIn = (b: Book) => b.pages.flatMap((p) => p.elements).find((e) => e.id === elId && e.type === 'text')
    let laid: Book | undefined
    applyTo(elId, (b) => {
      const at = findElement(b, elId), now = textIn(b), was = w && textIn(w.start)
      if (!at) return b
      // A drawer stores the words as they are typed; typed and taken back, they are as they were.
      const asItWas = value == null || (now?.type === 'text' && was?.type === 'text' && value === now.text && value === was.text)
      let out = value === undefined ? b : finishAnswer(at.pageId, elId, asItWas ? null : value, writingMeasure(b))(b)
      if (w && loose && asItWas) out = relayWriting(w.laid ?? w.start, writingMeasure(out))(out)
      laid = out
      return w && asItWas && out !== w.start && (loose || value != null) && sameBook(out, w.start) ? w.start : out // no undo step
    }, opts ?? (w ? { mergeKey: w.key, gesture: true } : undefined))
    if (w) w.laid = laid
  }

  function photoChosen(photoId: string) {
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
  const targetNo = target ? book.pages.indexOf(target) + 1 : 0
  const fixed = !target || !canDeletePage(book, target.id)
  const day = target?.day
  useEffect(() => { if (targetNo) { lastShown.current = targetNo - 1; onPageChange?.(targetNo - 1) } }, [targetNo]) // eslint-disable-line react-hooks/exhaustive-deps
  // dayPrompts reads only the book's pages, photos, camera offsets, picks and style.
  const prompts = useMemo(() => (day === undefined ? { shown: [], all: [] } : dayPrompts(book, day, items)),
    [book.pages, book.photos, book.cameraOffsetsMin, book.picks, book.theme, day, items]) // eslint-disable-line react-hooks/exhaustive-deps
  const noDays = !book.pages.some((p) => p.day !== undefined)
  const writeItems = useMemo(() => [
    ...(day === undefined ? [] : [...prompts.shown.map((p) => ({ key: p, label: p })),
      { key: 'more', label: 'More prompts…', disabled: prompts.all.length ? null : 'Every prompt is used for this day' }]),
    { key: 'paste', label: 'Paste in a diary…', disabled: noDays ? 'This book has no days yet' : null }], [prompts, day, noDays])
  const pieceItems = useMemo(() => PIECE_KINDS.map((kind) => ({ key: kind, label: PIECE_LABEL[kind] })), [])

  const actions: EditorActions = {
    go: (dir) => {
      const to = stepPage(targetNo - 1, dir, book.pages.length, show)
      if (to === null) return
      if (show === 'one') setActivePage(book.pages[to].id)
      go(spreadOf(to))
    },
    addText: () => addCentred((cx, cy, w) => {
      const bw = Math.min(80, w)
      const { font, color } = roleDefault(book.theme, coverChoice(book), null, 'inside')
      const said: Said = { key: 'newText' }
      return { id: uid(), type: 'text', box: { x: cx - bw / 2, y: cy - 6, w: bw, h: 12 }, rotation: 0, text: rendered(book, said), font, sizePt: 22 * sizeFactor(null, font), color, align: 'center', said }
    }),
    addStamp: () => addCentred((cx, cy) => {
      const said: Said = { key: 'newStamp', args: [new Date().getFullYear().toString()] }
      return { id: uid(), type: 'stamp', box: { x: cx - 18, y: cy - 8, w: 36, h: 16 }, rotation: -4, lines: rendered(book, said).split('\n'), color: STYLES[book.theme].stamp[0], said }
    }),
    addTape: () => addCentred((cx, cy) => {
      const id = uid()
      return { id, type: 'tape', box: { x: cx - 18, y: cy - 3.5, w: 36, h: 7 }, rotation: -6, color: pickTapeColor(book.theme, id) }
    }),
    addPiece: (kind) => addCentred((x, y, _w, page) => newPiece(kind, book, page, { x, y }, items)),
    addPhoto: (opener) => { stopDrawing(); openPicker('add', opener) },
    addQr: (opener) => { stopDrawing(); formOpener.current = opener; setQrForm(true) },
    write: (key, opener) => { if (key === 'paste') { stopDrawing(); endTyping(); formOpener.current = opener; setPasting(true) } else if (key === 'more') { formOpener.current = opener; setPromptsOpen(true) } else if (day !== undefined) writePrompt(day, key) },
    toggleDraw: toggleDrawing,
    stopDrawing,
    addPage,
    addSpecial,
    askDeletePage: () => { stopDrawing(); if (target) setConfirmDelete({ id: target.id, number: targetNo }) },
    bookStyle: (opener) => { stopDrawing(); openBookStyle(opener, false) },
    allPages: (opener) => { stopDrawing(); endTyping(); letGo(); formOpener.current = opener; setAllPages({ from: target?.id ?? null }) },
    setGuides: setShowGuides,
    setLineUp: (on) => { setLineUp(on); setLineUpOn(on) },
    setPrintPreview,
    setShow: (s) => setShowOn((on) => ({ ...on, [sideways ? 'sideways' : 'upright']: s })),
    preparePieces: () => ensurePieceFonts(book.theme),
  }
  const canTurn = (dir: 1 | -1) => stepPage(targetNo - 1, dir, book.pages.length, show) !== null
  const view: EditorView = {
    label: show === 'one' ? `Page ${targetNo} of ${book.pages.length}` : `Pages ${label}`, place: show === 'one' ? null : [cur + 1, count],
    canGoBack: canTurn(-1), canGoOn: canTurn(1),
    target, targetNo, fixed, day, drawing, guides: showGuides, lineUp, printPreview, show, saveState, writeItems, noPrompts: day === undefined && !noDays ? "Go to a day's pages to write about it" : null, pieceItems, specialItems,
  }
  const selectedEl = selected && book.pages.find((p) => p.id === selected.pageId)?.elements.find((e) => e.id === selected.elId)

  function pickSeveral() {
    setDrawing(false); setDrawer(null)
    setPicking(true)
    if (selectedEl && isPanoramaHalf(selectedEl)) pick(null)
    say(`${touch ? 'Tap' : 'Click'} things to select them`)
  }
  const arrangeFields = many ? picked && <ArrangeFields arrange={arrange} />
    : selectedEl && <ArrangeFields arrange={arrange} wide={isPanoramaHalf(selectedEl)} onPickSeveral={isPanoramaHalf(selectedEl) ? undefined : pickSeveral} />

  const choosePaperPhoto = (opener: HTMLElement) => { if (target) { paperPage.current = target.id; openPicker('paper', opener) } }
  /** Adds a thing to the selected ones, or takes it out. */
  function toggle(s: Selection) {
    if (drawing) return
    const els = book.pages.find((p) => p.id === s.pageId)?.elements ?? [], wide = (id: string) => els.some((e) => e.id === id && isPanoramaHalf(e))
    const here = chosenRef.current?.pageId === s.pageId ? chosenRef.current.ids.filter((id) => els.some((e) => e.id === id)) : []
    if (wide(s.elId)) {
      if (picking || (here.length && !here.includes(s.elId))) say(WIDE_ALONE)
      else if (here.length) pick(null)
      else select(s)
      return
    }
    const ids = here.includes(s.elId) ? here.filter((id) => id !== s.elId) : [...here.filter((id) => !wide(id)), s.elId]
    if (drawer !== 'arrange' || !ids.length) setDrawer(null)
    pick({ pageId: s.pageId, ids })
    say(`${ids.length} selected`, true)
    setActivePage(s.pageId)
  }
  /** Selects what a box was drawn round. */
  function lassoed(pageId: string, ids: string[], add: boolean) {
    const els = book.pages.find((p) => p.id === pageId)?.elements ?? []
    const was = add && chosen?.pageId === pageId ? chosen.ids.filter((id) => els.some((e) => e.id === id && !isPanoramaHalf(e))) : []
    if (!ids.length) return
    const all = [...was, ...ids.filter((id) => !was.includes(id))]
    pick({ pageId, ids: all })
    say(`${all.length} selected`, true)
  }

  /** Selects by a press on the page. A drawer about the last element stays for one that has the same. */
  function select(s: Selection | null) {
    if (drawing) return
    const el = s && book.pages.find((p) => p.id === s.pageId)?.elements.find((e) => e.id === s.elId)
    if (!(el && isAboutElement(drawer) && (drawer === 'arrange' || (selectionActions(el) as string[]).includes(drawer!)))) setDrawer(null)
    setSelection(s)
    if (s) setActivePage(s.pageId)
  }
  /** A finger's tap on the pages: on a thing, on paper, or beside them. */
  function tapped(target: globalThis.Element) {
    if (!target.contains(document.activeElement)) endTyping()
    const el = target.closest<HTMLElement>('[data-testid="el"]'), page = target.closest<HTMLElement>('[data-testid="page"]')?.dataset.pageId
    if (picking) { if (el?.dataset.id && page) toggle({ pageId: page, elId: el.dataset.id }); else if (page) setActivePage(page) }
    else if (el?.dataset.id && page) { select({ pageId: page, elId: el.dataset.id }); el.focus({ preventScroll: true }) }
    else if (page) { select(null); setActivePage(page) }
    else setDrawer(null)
  }
  useStageGestures({ stage, sheet, zoom, drawing, onTap: tapped, onSwipe: actions.go, canTurn, onZoom: zoomTo })
  function openText(elId: string) {
    typeInto.current = elId
    drawerOpener.current = stage.current?.querySelector<HTMLElement>('[data-testid="el"][data-selected]') ?? null
    setDrawer('text')
  }
  const onOpen = (d: DrawerId, button: HTMLButtonElement) => {
    if (d === 'text') typeInto.current = selected?.elId ?? null
    drawerOpener.current = button
    setDrawer(open === d ? null : d)
  }

  // A drawer about an element goes with it.
  const without = isAboutElement(drawer) && !(drawer === 'arrange' ? picked : selectedEl)
  const open = !compact || without ? null : drawer
  useEffect(() => { if (without) setDrawer(null) }, [without])
  // An answer to a writing prompt that nothing was written in goes when its drawer does.
  const writing = useRef<Selection | null>(null)
  const typing = open === 'text' ? selected : null
  useEffect(() => {
    const was = writing.current
    writing.current = typing
    if (was && was.elId !== typing?.elId) finishWriting(was.elId, null)
  }, [typing?.elId]) // eslint-disable-line react-hooks/exhaustive-deps
  const drawBar = drawing && <DrawBar theme={book.theme} color={penColor} widthId={penWidth} onColor={setPenColor} onWidth={setPenWidth} onDone={stopDrawing} />
  // Under the thumb on a phone held upright; elsewhere above the pages, or beside them.
  const barFirst = !(size === 'small' && !sideways)
  const turner = <PageTurner actions={actions} view={view} />
  const bar = !compact ? drawBar : drawBar || (many
    ? <SeveralBar arrange={arrange} open={open} onOpen={onOpen} takeFocus={takeFocus} onDone={() => { setDrawer(null); letGo() }}>{size === 'medium' && turner}</SeveralBar>
    : selectedEl
    ? <SelectionBar el={selectedEl} open={open} onOpen={onOpen} takeFocus={takeFocus} onReplace={(opener) => { setDrawer(null); openPicker('replace', opener) }}
        keepShape={keepShape} onKeepShape={setKeepShape} onDelete={arrange.remove} onDone={() => { setDrawer(null); setSelection(null) }}>{size === 'medium' && turner}</SelectionBar>
    : <CompactBar actions={actions} open={open} onOpen={onOpen} takeFocus={takeFocus}>{barFirst && turner}</CompactBar>)

  return (
    <AssetContext.Provider value={assets}>
      <div data-testid="editor" data-pages={book.pages.length} className="tb-editor" style={inset ? { paddingBottom: inset } : undefined}>
        {!compact && <EditorToolbar actions={actions} view={view} drawButton={drawButton} />}
        {compact && saveState === 'error' && <p role="alert" className="tb-editor__failed"><SaveState state={saveState} /></p>}
        {!barFirst && turner}
        {barFirst && bar}
        {/* The stage is the same element in every arrangement, so what is typed on a page lives through a change. */}
        <div ref={main} className="tb-editor__main">
          <div className="tb-editor__body">
            {!compact && <StickerTray stickers={stickers} userStickers={book.userStickers} onAdd={(id) => addSticker(id)} onUpload={upload} />}
            <div key="stage" ref={stage} className="tb-editor__stage" data-zoomed={zoomed || undefined}
              onPointerDownCapture={(e) => { if (isFinger(e)) setFingerOnBook(true) }}
              onPointerDown={(e) => { if (e.target === e.currentTarget && !isFinger(e)) setDrawer(null) }}>
              <SpreadView sheet={sheet} keepShape={keepShape} lineUp={lineUp} book={book} spread={cur} scale={scale} only={show === 'one' ? target?.id : null} showGuides={showGuides} selection={picked} picking={picking} active={target?.id ?? null} printPreview={printPreview} autoEdit={autoEdit} onAutoEdit={() => setAutoEdit(null)} onFinishAnswer={finishWriting} onTyping={onTyping}
                onSelect={select} onToggle={toggle} onLasso={lassoed} onEditText={compact ? (el) => { if (textLabel(el)) openText(el.id) } : undefined} onPageDown={setActivePage}
                onDropSticker={(pageId, id, x, y) => add(pageId, stickerAt(id, x, y))}
                drawing={drawing ? { color: penHex(book.theme, penColor), widthMm: PEN_WIDTHS.find((w) => w.id === penWidth)!.mm, onStroke } : null} />
            </div>
            {compact && <ZoomButtons zoom={zoom} onZoom={(z) => zoomTo(z)} />}
            {fingerBar && <TouchBar el={selectedEl || null} zoom={zoom} onZoom={(z) => zoomTo(z)} keepShape={keepShape} onKeepShape={setKeepShape}
              onEditText={() => { if (selected) setAutoEdit(selected.elId) }} onReplace={(opener) => openPicker('replace', opener)} onDelete={arrange.remove} onDone={letGo} several={many ? picked?.ids.length ?? 0 : null} />}
            {!compact && <Inspector selection={selected} onReplacePhoto={(opener) => openPicker('replace', opener)}
              page={target} pageNumber={targetNo} onOpenBookStyle={(opener) => openBookStyle(opener, true)} items={items} onFinishAnswer={finishWriting} onTyping={onTyping} onLetters={changeLetters}
              onChoosePaperPhoto={choosePaperPhoto} onDelete={arrange.remove} arrange={arrangeFields} several={many ? { count: picked?.ids.length ?? 0, picking, onDone: letGo } : null} onPickSeveral={pickSeveral} onPaste={arrange.canPaste ? arrange.paste : undefined} />}
            <SaidLine said={said} />
          </div>
          {open && (
            <Drawer key={open} tall={open === 'crop' && size === 'small'} onResize={() => showSelected()}
              title={(open === 'text' && selectedEl && textLabel(selectedEl)) || DRAWER_TITLE[open](targetNo)} from={sideways ? 'side' : 'bottom'} onClose={() => setDrawer(null)} returnFocusTo={drawerOpener}>
              {open === 'add' && <AddDrawer actions={actions} view={view} onPaste={arrange.canPaste ? arrange.paste : undefined} opener={drawerOpener.current} onDone={() => setDrawer(null)} />}
              {open === 'stickers' && <StickerTray bare stickers={stickers} userStickers={book.userStickers} onAdd={(id) => { setDrawer(null); addSticker(id) }} onUpload={async (f) => { await upload(f); setDrawer(null) }} />}
              {open === 'page' && (
                <PageDrawer actions={actions} view={view} onPickSeveral={pickSeveral} opener={drawerOpener.current} onDone={() => setDrawer(null)}>
                  {target && <PagePanel page={target} pageNumber={targetNo} items={items} onChoosePaperPhoto={choosePaperPhoto} onOpenBookStyle={(opener) => openBookStyle(opener, true)} />}
                </PageDrawer>
              )}
              {(open === 'text' || open === 'look' || open === 'crop') && (
                <Inspector part={open} selection={selected} onDelete={arrange.remove} items={items} onFinishAnswer={finishWriting} onTyping={onTyping} onLetters={changeLetters}
                  takeFocus={open === 'text' && typeInto.current === selected?.elId} />
              )}
              {open === 'arrange' && arrangeFields}
              {open === 'more' && <MoreDrawer actions={actions} view={view} canShowOne={size === 'small'} />}
            </Drawer>
          )}
        </div>
        {!barFirst && bar}
        {picker && (
          <PhotoPicker photos={book.photos} items={items} current={picker === 'replace' && selectedEl?.type === 'photo' ? selectedEl.photoId
              : picker === 'paper' ? book.pages.find((p) => p.id === paperPage.current)?.bgPhotoId : undefined}
            onPick={photoChosen} onCancel={() => setPicker(null)} returnFocusTo={pickerOpener} />
        )}
        {qrForm && <QrForm lang={langOf(book)} returnFocusTo={formOpener} onCancel={() => setQrForm(false)}
          onAdd={(url, caption) => { setQrForm(false); addCentred((cx, cy) => newQrEl(url, caption, { x: cx, y: cy }, langOf(book))) }} />}
        {promptsOpen && day !== undefined && <PromptDialog prompts={prompts.all} returnFocusTo={formOpener} onCancel={() => setPromptsOpen(false)}
          onChoose={(p) => { setPromptsOpen(false); writePrompt(day, p) }} />}
        {pasting && <PasteDiary book={book} items={items} draft={diary} returnFocusTo={formOpener} onClose={() => setPasting(false)} onAdd={diaryAdded} />}
        {bookStyle && <BookStylePanel items={items} at={bookStyle.at} inView={bookStyle.inView} onUseCover={showCover} onClose={() => setBookStyle(null)} returnFocusTo={bookStyleOpener} />}
        {allPages && <PagesView current={allPages.from} returnFocusTo={formOpener} onGo={(id) => { setAllPages(null); goToPage(id) }} onClose={() => { setAllPages(null); goToPage(allPages.from) }} />}
        {confirmDelete && (
          <ConfirmDialog title={`Delete page ${confirmDelete.number}?`} confirmLabel="Delete page"
            message={`Page ${confirmDelete.number} and everything on it is removed. The book stays a multiple of 4 pages (blank notes pages are added or dropped at the end). You can undo it.`}
            onCancel={() => setConfirmDelete(null)}
            onConfirm={() => {
              const id = confirmDelete.id
              setConfirmDelete(null); letGo(); setActivePage(null)
              apply(deletePage(id))
            }} />
        )}
      </div>
    </AssetContext.Provider>
  )
}
