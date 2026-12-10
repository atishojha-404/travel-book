// The book editor: sticker tray | spread | inspector, with a toolbar for spreads, undo and adding
// elements. Keyboard (ignored while typing in a field): Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z (or
// Ctrl+Y) redo, Escape deselects, Delete/Backspace removes the selection, arrows nudge it 1 mm
// (Shift 5 mm; a burst of nudges is one undo step). Handled here against the selection, not
// element focus, so they work right after adding from the tray or toolbar.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { uid, type Element } from '../../core/model'
import { addElement, addUserSticker, moveElement, removeElement, type Op } from '../../core/ops'
import { pageSide } from '../../core/layout/spreads'
import { safeBox } from '../../core/units'
import { AssetContext, type AssetSource } from '../assets'
import { INK_BLUE, STAMP_RED, installFonts } from '../render/fonts'
import { useStickerManifest, type StickerDef } from '../stickers'
import { useBook } from '../useBook'
import { Inspector } from './Inspector'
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

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

export function Editor({ assets, scale: fixedScale, stickers: given, initialSpread = 0, onSpreadChange }: Props) {
  const { book, apply, undo, redo, canUndo, canRedo, saveState } = useBook()
  const stickers = useStickerManifest(given)
  const [spread, setSpread] = useState(initialSpread)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [showGuides, setShowGuides] = useState(true)
  const [fitScale, setFitScale] = useState(3)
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
      if (isTyping(e.target)) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      else if (mod && k === 'y') { e.preventDefault(); redo() }
      else if (e.key === 'Escape') setSelection(null)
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
  }, [undo, redo, apply, selected])

  /** The page new things go on: the selected element's page if visible, else the right-hand page. */
  const targetPage = useCallback(() => {
    const [l, r] = spreadPages(book.pages.length, cur)
    if (selected) {
      const i = book.pages.findIndex((p) => p.id === selected.pageId)
      if (i === l || i === r) return book.pages[i]
    }
    const i = r ?? l
    return i === null ? null : book.pages[i]
  }, [book.pages, cur, selected])

  const add = useCallback((pageId: string, el: Element, extra?: Op) => {
    apply(extra ? (b) => addElement(pageId, el)(extra(b)) : addElement(pageId, el))
    setSelection({ pageId, elId: el.id })
  }, [apply])

  const stickerAt = (stickerId: string, cx: number, cy: number): Element =>
    ({ id: uid(), type: 'sticker', stickerId, rotation: 0, box: { x: cx - STICKER_SIZE_MM / 2, y: cy - STICKER_SIZE_MM / 2, w: STICKER_SIZE_MM, h: STICKER_SIZE_MM } })

  function addCentred(make: (cx: number, cy: number, safeW: number) => Element, extra?: Op) {
    const page = targetPage()
    if (!page) return
    const s = safeBox(book, pageSide(book.pages.indexOf(page)))
    add(page.id, make(s.x + s.w / 2, s.y + s.h / 2, s.w), extra)
  }

  const addSticker = (stickerId: string, extra?: Op) => addCentred((cx, cy) => stickerAt(stickerId, cx, cy), extra)

  async function upload(file: File) {
    const s = await assets.saveUserSticker(file)
    addSticker(`user:${s.id}`, addUserSticker(s))
  }

  function go(to: number) {
    const n = Math.max(0, Math.min(count - 1, to))
    setSpread(n); setSelection(null); onSpreadChange?.(n)
  }

  const [l, r] = spreadPages(book.pages.length, cur)
  const label = [l, r].filter((x) => x !== null).map((x) => x! + 1).join('–')
  const btn = { padding: '3px 10px', fontSize: 14 }

  return (
    <AssetContext.Provider value={assets}>
      <div data-testid="editor" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        <div role="toolbar" aria-label="Editor" style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '6px 10px', borderBottom: '1px solid var(--border)', flexWrap: 'wrap', fontSize: 14 }}>
          <button type="button" style={btn} onClick={() => go(cur - 1)} disabled={cur === 0} aria-label="Previous spread">‹ Prev</button>
          <span data-testid="spread-label" style={{ minWidth: 110 }}>Pages {label} · {cur + 1}/{count}</span>
          <button type="button" style={btn} onClick={() => go(cur + 1)} disabled={cur >= count - 1} aria-label="Next spread">Next ›</button>
          <span style={{ width: 12 }} />
          <button type="button" style={btn} onClick={undo} disabled={!canUndo} title="Ctrl/Cmd+Z">Undo</button>
          <button type="button" style={btn} onClick={redo} disabled={!canRedo} title="Ctrl/Cmd+Shift+Z">Redo</button>
          <span style={{ width: 12 }} />
          <button type="button" style={btn} onClick={() => addCentred((cx, cy, w) => {
            const bw = Math.min(80, w)
            return { id: uid(), type: 'text', box: { x: cx - bw / 2, y: cy - 6, w: bw, h: 12 }, rotation: 0, text: 'Dear diary…', font: 'caveat', sizePt: 22, color: INK_BLUE, align: 'center' }
          })}>Add text</button>
          <button type="button" style={btn} onClick={() => addCentred((cx, cy) =>
            ({ id: uid(), type: 'stamp', box: { x: cx - 18, y: cy - 8, w: 36, h: 16 }, rotation: -4, lines: ['VISITED', new Date().getFullYear().toString()], color: STAMP_RED }))}>Add stamp</button>
          <button type="button" style={btn} onClick={() => addCentred((cx, cy) =>
            ({ id: uid(), type: 'tape', box: { x: cx - 18, y: cy - 3.5, w: 36, h: 7 }, rotation: -6, color: '#f4d03f' }))}>Add tape</button>
          <label style={{ display: 'flex', gap: 4, alignItems: 'center', marginLeft: 8 }}>
            <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} /> Guides
          </label>
          <span data-testid="save-status" data-state={saveState} style={{ marginLeft: 'auto', opacity: 0.7 }}>
            {saveState === 'saved' ? 'All changes saved' : saveState === 'error' ? 'Autosave failed' : 'Saving…'}
          </span>
        </div>
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <StickerTray stickers={stickers} userStickers={book.userStickers} onAdd={(id) => addSticker(id)} onUpload={upload} />
          <div ref={stage} style={{ flex: 1, minWidth: 0, overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, boxSizing: 'border-box', background: '#8a8378' }}>
            <SpreadView book={book} spread={cur} scale={scale} showGuides={showGuides} selection={selected} onSelect={setSelection}
              onDropSticker={(pageId, id, x, y) => add(pageId, stickerAt(id, x, y))} />
          </div>
          <Inspector selection={selected} onDelete={() => {
            if (!selected) return
            apply(removeElement(selected.pageId, selected.elId))
            setSelection(null)
          }} />
        </div>
      </div>
    </AssetContext.Provider>
  )
}

