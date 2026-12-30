// The Book style panel (toolbar "Book style", or "Open Book style" on the cover and back, which opens it at that
// cover's section): the four styles as small previews of the cover and a content page, a section for each cover
// (CoverSection), day headings, page numbers and saved looks. Every change applies at once, as one undo step, and shows live on the
// spread behind the panel.
import { Palette } from 'lucide-react'
import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { applyLook, lookOf } from '../../core/bookLook'
import { headingsToChange, putPlacesInHeadings } from '../../core/dayPlace'
import { coverSlots } from '../../core/coverPhotos'
import type { CoverSide } from '../../core/layout/coverLayout'
import { pageSide } from '../../core/layout/spreads'
import { LANGS, LANG_LABEL, LANG_NAME, langOf, type LangId } from '../../core/lang'
import { setLanguage } from '../../core/language'
import { applyStyle, coverHeroId, setBackPhoto, setCoverPhoto } from '../../core/look'
import type { MediaItem } from '../../core/media'
import type { Book, Page, StyleId } from '../../core/model'
import { setPageNumbers, type ApplyOptions, type Op } from '../../core/ops'
import { STYLES } from '../../core/styles'
import { defaultLookName, LOOK_NAME_MAX, LOOKS_FULL, saveLook } from '../../platform/looks'
import { Button, Modal, cx } from '../kit'
import { chosenLook, FROM_FILE, FROM_FILE_LABEL, LooksDialog, reasonOf, useSavedLooks } from '../LooksDialog'
import { pageSizeLabel } from '../PageSizeSetting'
import { TOO_MANY_PAGES, loadFontsToChoose, relaid, withItsFonts } from '../measureWriting'
import { PageView } from '../render/PageView'
import { useBook } from '../useBook'
import { CoverSection } from './CoverSection'
import { MenuButton, type MenuItem } from './MenuButton'
import { PhotoPicker } from './PhotoPicker'

/** Width (px) of each page in a style preview. */
const PREVIEW_W = 64

const STYLE_IDS = Object.keys(STYLES) as StyleId[]
/** At most one "before the style" version this often, so trying styles one after another keeps one. */
const STYLE_VERSION_MS = 2 * 60 * 1000

/** The cover and the first content page (else the first page after the cover) of a book. */
function previewPages(b: Book): Page[] {
  const cover = b.pages.find((p) => p.kind === 'cover')
  const inside = b.pages.find((p) => p.kind === 'content') ?? b.pages.find((p) => p.kind !== 'cover')
  return [cover, inside].filter((p): p is Page => !!p)
}

/**
 * Where the panel's top goes (px from the viewport top): just below the editor's toolbar (else the app header), so
 * the logo, the steps and the toolbar stay in view over it. Measured when the panel opens.
 */
function usePanelTop(): number {
  const [top, setTop] = useState(0)
  useLayoutEffect(() => {
    const bar = document.querySelector('.tb-editor__bar') ?? document.querySelector('.tb-header')
    setTop(bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0)
  }, [])
  return top
}

interface Props {
  onClose(): void
  /** The button that opened the panel; focus goes back to it on close. */
  returnFocusTo: RefObject<HTMLElement | null>
  /** The trip's photos, for the back cover's facts and strip. */
  items: MediaItem[]
  /** The cover whose section the panel opens at; left out, it opens at the top. */
  at?: CoverSide | null
  /** The cover the panel must leave in view when it opens. */
  inView?: CoverSide
  /** A control of a cover's section is used: that cover should be the one shown. */
  onUseCover?(side: CoverSide): void
}

const isColourBox = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && t.type === 'color'
/** How long (ms) after a move a quick second click may still be meant for what was under the pointer. */
const MOVED_MS = 500

/**
 * The cover the panel stays off, and how to change it. One rule: the panel moves when a control has been used, never
 * before the click that uses it has landed, and not while a colour box is open. After a colour box it moves with the next
 * sign of the owner back on the page: the pointer over it, a key let go, or a click once that is handled.
 *
 * No event says that a colour box has closed. Where the browser tells whether one is open (':open'), that is asked;
 * elsewhere a "change" or the first colour again (it was cancelled) may be the end. Any other control used is one for sure.
 */
function useClearOf(start: CoverSide): [side: CoverSide, use: (side: CoverSide) => void] {
  const [side, setSide] = useState(start)
  const state = useRef({ side: start, wanted: start, movedAt: -Infinity, box: null as null | { el: HTMLInputElement; first: string; seenOpen: boolean; mayBeOver: boolean } })
  const settle = () => {
    const s = state.current
    if (s.box || s.side === s.wanted) return
    s.side = s.wanted
    s.movedAt = performance.now()
    setSide(s.wanted)
  }
  useEffect(() => {
    const s = state.current
    const isOpen = (el: Element) => { try { return el.matches(':open') } catch { return false } }
    const opened = (el: HTMLInputElement, first = '') => (s.box ??= { el, first, seenOpen: false, mayBeOver: false })
    const backOnPage = () => {
      const { box } = s
      if (box) {
        const open = isOpen(box.el)
        box.seenOpen ||= open
        if (open || !(box.seenOpen || (box.mayBeOver && document.hasFocus()))) return
        s.box = null
      }
      settle()
    }
    /** The second click of a double click, or one beside the panel, is not for what the move put under the pointer. */
    const isStray = (e: MouseEvent) => performance.now() - s.movedAt < MOVED_MS
      && (e.detail > 1 || (e.target instanceof Element && e.target.classList.contains('tb-bookstyle-backdrop')))
    const drop = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation() }
    const on: { [K in keyof WindowEventMap]?: (e: WindowEventMap[K]) => void } = {
      mousedown: (e) => { if (isStray(e)) drop(e) },
      click: (e) => {
        if (isStray(e)) { drop(e); return }
        s.box = null
        if (isColourBox(e.target)) opened(e.target, e.target.value)
        else setTimeout(settle) // after what the click does
      },
      keydown: (e) => { if (!isColourBox(e.target)) s.box = null },
      keyup: backOnPage,
      pointermove: (e) => { if (!e.buttons) backOnPage() },
      input: (e) => {
        if (!isColourBox(e.target)) return
        const box = opened(e.target)
        box.seenOpen ||= isOpen(box.el)
        box.mayBeOver = box.el.value === box.first
      },
      change: (e) => { if (s.box && e.target === s.box.el) s.box.mayBeOver = true },
      focusout: (e) => { if (e.target === s.box?.el && document.activeElement !== e.target) s.box = null },
    }
    const all = Object.entries(on) as [string, EventListener][]
    for (const [name, fn] of all) window.addEventListener(name, fn, true)
    return () => { for (const [name, fn] of all) window.removeEventListener(name, fn, true) }
  }, [])
  return [side, (to) => { state.current.wanted = to; settle() }]
}

export function BookStylePanel({ onClose, returnFocusTo, items, at = null, inView = at ?? 'front', onUseCover }: Props) {
  const { book, apply, keepVersion } = useBook()
  const titleId = useId()
  // A style or cover change keeps the book as a version first, throttled (in the provider, so closing the panel does
  // not restart it). Choosing what is already in use changes nothing worth keeping.
  const restyle = (op: Op, opts?: ApplyOptions) => {
    // On the book as it is by then: a style may have waited for its font.
    apply((b) => {
      const next = op(b)
      if (next !== b) void keepVersion('before-style', undefined, { throttleMs: STYLE_VERSION_MS })
      return next
    }, opts)
  }
  // Another style's letters take more room or less, so writing is laid out anew with them.
  const [tooMany, setTooMany] = useState(false)
  const chooseStyle = (id: StyleId) => { setTooMany(false); withItsFonts(book, applyStyle(id), () => restyle(relaid(applyStyle(id), () => setTooMany(true)))) }
  useEffect(() => loadFontsToChoose(), [])
  const [clearOf, keepClearOf] = useClearOf(inView)
  // Beside the page, wherever it is: in a book with an odd number of pages the back is a right-hand page.
  const atEnd = pageSide(Math.max(0, book.pages.findIndex((p) => p.kind === (clearOf === 'back' ? 'back' : 'cover')))) === 'left'
  const showCover = (side: CoverSide) => { onUseCover?.(side); keepClearOf(side) }
  const pickPhoto = (side: CoverSide) => (slot: number, opener: HTMLElement) => { showCover(side); setPicking({ side, slot, opener }) }
  /** The cover photo being picked: its cover, its slot and the button that asked. */
  const [picking, setPicking] = useState<{ side: CoverSide; slot: number; opener: HTMLElement } | null>(null)
  /** The last "Put place names" click: how many headings it changed and how many were left to change after it. */
  const [renamed, setRenamed] = useState<{ count: number; left: number } | null>(null)
  const manageButton = useRef<HTMLButtonElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const top = usePanelTop()
  const looks = useLooks(items)
  const cancelNaming = () => { looks.setNaming(null); saveButton.current?.focus() }

  // Each style's look of this book, recomputed only when the book changes, and behind the change itself.
  const later = useDeferredValue(book)
  const styled = useMemo(() => new Map(STYLE_IDS.map((id) => [id, applyStyle(id)(later)])), [later])

  const frontId = useId(), backId = useId()
  // After the dialog has taken focus, the heading of the section it was opened for.
  useEffect(() => {
    if (!at) return
    const heading = document.getElementById(at === 'back' ? backId : frontId)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView?.({ block: 'start' })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // The button that asked for a cover photo goes when the design has no use for it: focus stays in its section.
  const asked = useRef<string | null>(null)
  useEffect(() => {
    if (picking) { asked.current = picking.side === 'back' ? backId : frontId; return }
    if (asked.current && document.activeElement === document.body) document.getElementById(asked.current)?.focus()
    asked.current = null
  }, [picking, frontId, backId])

  const headings = headingsToChange(book)
  // An undo (or any edit) that changes what is left to change makes the old count wrong, so drop it.
  if (renamed && renamed.left !== headings) setRenamed(null)
  const headingHintId = useId()
  const numbersHintId = useId()
  const langHintId = useId()
  const langNoteId = useId()
  const lang = langOf(book)
  // An older English book has nothing to rewrite, and Rebuild layout would replace its edited pages for nothing.
  const showLangNote = book.pages.length > 0 && !book.langReady && lang !== 'en'

  const scale = PREVIEW_W / book.trim.w

  return (
    <>
      <Modal labelledBy={titleId} className="tb-bookstyle" backdropClassName={cx('tb-dialog-backdrop--clear tb-bookstyle-backdrop', atEnd && 'tb-bookstyle-backdrop--end')}
        backdropStyle={{ '--tb-panel-top': `${top}px` } as CSSProperties}
        onClose={onClose} returnFocusTo={returnFocusTo}>
        <div className="tb-bookstyle__head">
          <h2 id={titleId}>Book style</h2>
          <Button size="sm" variant="primary" onClick={onClose}>Done</Button>
        </div>

        <h3 className="tb-editor__section">Style</h3>
        <div className="tb-bookstyle__styles">
          {STYLE_IDS.map((id) => {
            const b = styled.get(id)!
            return (
              <button key={id} type="button" aria-pressed={book.theme === id} className="tb-bookstyle__style"
                onClick={() => chooseStyle(id)}>
                <span className="tb-bookstyle__preview" aria-hidden="true">
                  {previewPages(b).map((p) => (
                    <PageView key={p.id} page={p} book={b} scale={scale} preview data-testid="style-preview" className="tb-bookstyle__page" />
                  ))}
                </span>
                <span className="tb-bookstyle__name">{STYLES[id].label}</span>
              </button>
            )
          })}
        </div>
        <p className="tb-hint" role="status">{tooMany && TOO_MANY_PAGES}</p>

        {/* A language change rewrites only words, so it is one undo step and keeps no version. */}
        <label className="tb-pick__field">Book language
          <select className="tb-select" value={lang} aria-describedby={showLangNote ? `${langHintId} ${langNoteId}` : langHintId}
            onChange={(e) => apply(setLanguage(e.target.value as LangId))}>
            {LANGS.map((id) => <option key={id} value={id}>{LANG_LABEL[id]}</option>)}
          </select>
        </label>
        <p id={langHintId} className="tb-hint">Dates and headings the app writes. Words you changed stay as they are.</p>
        {showLangNote && (
          <p id={langNoteId} className="tb-hint">Pages built before this version keep their headings. Rebuild layout to write them in {LANG_NAME[lang]}.</p>
        )}

        <CoverSection side="front" headingId={frontId} items={items} restyle={restyle} onUse={() => showCover('front')} onPickPhoto={pickPhoto('front')} />
        {book.pages.some((p) => p.kind === 'back') && (
          <CoverSection side="back" headingId={backId} items={items} restyle={restyle} onUse={() => showCover('back')} onPickPhoto={pickPhoto('back')} />
        )}

        <h3 className="tb-editor__section">Day headings</h3>
        <Button size="sm" disabled={headings === 0} aria-describedby={headingHintId}
          onClick={() => {
            setRenamed({ count: headings, left: headingsToChange(putPlacesInHeadings(book)) })
            apply(putPlacesInHeadings)
          }}>Put place names in day headings</Button>
        <p id={headingHintId} className="tb-hint" role="status">
          {renamed ? `Changed ${renamed.count} ${renamed.count === 1 ? 'heading' : 'headings'}` : headings === 0 ? 'No day headings to change' : 'Replaces dates in headings you have not edited'}
        </p>

        <h3 className="tb-editor__section">Page numbers</h3>
        <label className="tb-bookstyle__check">
          <input type="checkbox" aria-describedby={numbersHintId} checked={book.pageNumbers === true} onChange={(e) => apply(setPageNumbers(e.target.checked))} />
          <span>Show page numbers</span>
        </label>
        <p id={numbersHintId} className="tb-hint">In the bottom outside corner. Left off the covers, and where something lies there.</p>

        <h3 className="tb-editor__section">Looks</h3>
        <div className="tb-bookstyle__looks">
          <Button ref={saveButton} size="sm" onClick={() => looks.startSaving(defaultLookName(book))}>Save this look</Button>
          <MenuButton label="Use a saved look" icon={<Palette />} items={looks.menu} revealOnOpen onChoose={(k) => void looks.use(k)} />
          <Button ref={manageButton} size="sm" variant="ghost" onClick={() => looks.setManaging(true)}>Manage looks…</Button>
        </div>
        {looks.naming !== null && (
          <form className="tb-bookstyle__lookname" data-own-escape="" onSubmit={(e) => { e.preventDefault(); void looks.save() }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelNaming() } }}>
            <label className="tb-pick__field">Name of the look
              <input className="tb-input" value={looks.naming} maxLength={LOOK_NAME_MAX} autoFocus
                onChange={(e) => looks.setNaming(e.target.value)} />
            </label>
            <Button size="sm" type="submit" variant="primary" disabled={!looks.naming.trim()}>Save</Button>
            <Button size="sm" variant="ghost" onClick={cancelNaming}>Cancel</Button>
          </form>
        )}
        <p className="tb-hint" role="status">{looks.message}</p>
      </Modal>
      {looks.managing && (
        <LooksDialog looks={looks.saved} reload={looks.reload} onClose={() => looks.setManaging(false)} returnFocusTo={manageButton} />
      )}
      {picking && (
        <PhotoPicker photos={book.photos} items={items} returnFocusTo={picking.opener}
          current={(coverSlots(book, picking.side).shown[picking.slot] ?? (picking.slot ? null : coverHeroId(book, picking.side))) ?? undefined}
          onCancel={() => setPicking(null)}
          onPick={(id) => { setPicking(null); apply((picking.side === 'back' ? setBackPhoto : setCoverPhoto)(id, picking.slot)) }} />
      )}
    </>
  )
}

/**
 * The panel's Looks section: saving this book's look under a name, using a saved look (or another book's file)
 * without its page size, after keeping a before-look version, and the Manage looks dialog.
 */
function useLooks(items: MediaItem[]) {
  const { book, apply, keepVersion } = useBook()
  const { looks: saved, reload } = useSavedLooks()
  const [naming, setNaming] = useState<string | null>(null)
  const [managing, setManaging] = useState(false)
  const [message, setMessage] = useState('')
  const saving = useRef(false)

  const menu: MenuItem<string>[] = [...saved.map((l) => ({ key: l.id, label: l.name })), { key: FROM_FILE, label: FROM_FILE_LABEL }]

  const startSaving = (name: string) => { setMessage(''); setNaming(name) }

  async function save() {
    // A second submit while the first is still saving would save the look twice.
    if (naming === null || !naming.trim() || saving.current) return
    saving.current = true
    try {
      const s = await saveLook(naming, lookOf(book, items))
      setNaming(null)
      setMessage(`Saved "${s.name}".`)
    } catch (e) {
      const why = reasonOf(e)
      setMessage(why === LOOKS_FULL ? LOOKS_FULL : `Couldn't save the look: ${why}`)
    } finally {
      saving.current = false
    }
    await reload()
  }

  async function use(key: string) {
    setMessage('')
    const c = await chosenLook(key, saved)
    if (!c) return
    if ('message' in c) { setMessage(c.message); return }
    // Not awaited: the provider has already taken the current book, and a slow store must not hold this up.
    const look = applyLook(c.look, { pageSize: false, items })
    withItsFonts(book, look, () => {
      void keepVersion('before-look')
      let tooMany = false
      apply(relaid(look, () => { tooMany = true }))
      const t = c.look.trim
      const sameSize = Math.abs(t.w - book.trim.w) < 0.01 && Math.abs(t.h - book.trim.h) < 0.01
      setMessage(tooMany ? TOO_MANY_PAGES : sameSize ? `Used "${c.name}".` : `Used "${c.name}". The page size stays at ${pageSizeLabel(book.trim)}; change it under Page size.`)
    })
  }

  return { saved, reload, menu, naming, setNaming, startSaving, save, use, managing, setManaging, message }
}
