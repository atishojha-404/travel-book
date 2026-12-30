// One editable element: select, drag to move, corner handles to resize (Shift keeps the aspect; a travel
// piece always keeps it), a rotate handle, double-click to edit text inline. (Delete and arrow nudges are handled by the
// Editor against the selection, so they work without this element having focus.)
// Drags preview locally and commit a single op on release, so each gesture is one undo step;
// pointer travel under DRAG_THRESHOLD_PX is a click, not a gesture.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { uid, type Box, type Element, type Mm, type StyleId } from '../../core/model'
import { CORNER_SIGN, pinCorner, type Corner } from '../../core/corner'
import { around, moveElements, seenBox, type Placed } from '../../core/arrange'
import { updateElement, type ApplyOptions } from '../../core/ops'
import { langOf } from '../../core/lang'
import { finishAnswer } from '../../core/prompts'
import { isPanoramaHalf } from '../../core/layout/panorama'
import { PIECE_LABEL } from '../../core/pieces'
import { qrResizeBox } from '../../core/qrCode'
import { LIMITS } from '../../core/serialize'
import { besideOn, catchMm, startMove, startResize, type Shape } from '../../core/snap'
import { boxStyle, trimClipPath } from '../render/common'
import { TrimClip } from '../render/PageView'
import { POLAROID_INSET } from '../../core/style'
import { captionLook } from '../../core/styles'
import { textCss } from '../render/TextEl'
import { isFinger, useTouch } from '../touch'
import { lookKey } from '../keys'
import { useBook } from '../useBook'
import { noteDragging, showMarks, showWay, useWay } from './dragStore'
import { CANCEL, HANDLE_HIT, HANDLE_LOOK, TAP_SLOP, handleOut, rotateSide, settle } from './gestures'

export const MIN_SIZE_MM = 3
export const DRAG_THRESHOLD_PX = 3
const HANDLE_PX = 10
/** A finger's handle: a clear box to hold, with what is seen of it in the middle. */
const HIT = { display: 'grid', placeItems: 'center' } as const
const RING = '0 0 0 1.5px #2f6fd6'
const LOOK = { width: HANDLE_LOOK, height: HANDLE_LOOK, background: '#fff', border: '1.5px solid #2f6fd6', boxSizing: 'border-box' } as const


type Gesture = { /** The pointer it is of: another, such as a palm, has no part in it. */ id: number; px: number; py: number; active: boolean; /** What moves together. */ group?: readonly string[]; /** What a press that moves nothing does as it ends. */ click?(): void; /** Begun with a key that adds, on a thing not selected: it is dragged alone, and freely while that is held. */ alone?: boolean; /** Lining up, once it moves. */ move?: ReturnType<typeof startMove>; resize?: ReturnType<typeof startResize> } & (
  | { kind: 'move'; x0: number; y0: number }
  | { kind: 'rotate'; cx: number; cy: number; from: number }
  | { kind: 'resize'; corner: Corner; x0: number; y0: number })

const rad = (d: number) => (d * Math.PI) / 180
const round = (v: number, step: number) => Math.round(v / step) * step

/** Whether a press or a key adds to the selection. */
export const isAdding = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean => e.shiftKey || e.ctrlKey || e.metaKey

/** Box after dragging `corner` by (dx, dy) mm in page space; the opposite corner stays fixed. */
export function resizeBox(box: Box, rotation: number, corner: Corner, dx: number, dy: number, keepAspect: boolean): Box {
  const [sx, sy] = CORNER_SIGN[corner]
  const c = Math.cos(rad(rotation)), s = Math.sin(rad(rotation))
  const lx = dx * c + dy * s, ly = -dx * s + dy * c // into the element's own axes
  let w = box.w + sx * lx, h = box.h + sy * ly
  if (keepAspect) {
    // Follow the axis the pointer changed most (relative to the box), so a drag straight in along one axis shrinks.
    const fw = w / box.w, fh = h / box.h
    const f = Math.max(Math.abs(fw - 1) >= Math.abs(fh - 1) ? fw : fh, MIN_SIZE_MM / Math.min(box.w, box.h))
    w = box.w * f; h = box.h * f
  }
  w = Math.max(MIN_SIZE_MM, w); h = Math.max(MIN_SIZE_MM, h)
  return pinCorner(box, rotation, corner, w, h)
}

/** Clockwise angle (degrees, -180..180] of the pointer around a centre; 0 = straight up. */
export function pointerAngle(cx: number, cy: number, x: number, y: number): number {
  const a = (Math.atan2(x - cx, -(y - cy)) * 180) / Math.PI
  return a === -180 ? 180 : a
}

interface Props {
  el: Element
  pageId: string
  scale: number
  selected: boolean
  /** All the ids of the page's selected things when it is one of several: they are moved together, and none has handles. */
  group?: readonly string[] | null
  /** Each press adds it to the selection or takes it out, as with Shift. */
  picking?: boolean
  /** Whether something else lies over it where it is now, the selected ones having been dragged `by` together: it is shown behind that. */
  covered?(at: Placed, by: { dx: Mm; dy: Mm } | null): boolean
  /** A finger's resize keeps its proportions (a mouse has Shift). */
  keepShape?: boolean
  /** It catches on what is beside it while it is dragged or resized. */
  lineUp?: boolean
  /** Draw mode: the element ignores the pointer, so a press on any part of it (even past the page edge) neither
   * selects nor moves it. */
  drawing?: boolean
  /** A CSS filter for the element's content only (the print preview); the outline and handles stay unfiltered. */
  dim?: string
  /** Open the inline editor now (a new writing answer); `onAutoEdit` clears the request once editing starts. */
  autoEdit?: boolean
  onAutoEdit?(): void
  /** Where text is typed beside the page: asked for by a double press or `autoEdit`, in place of typing on the page. */
  onEditText?(): void
  onSelect(): void
  /** Adds it to what is selected, or takes it out. */
  onToggle?(): void
  /** Ends typing in a writing prompt's answer (see finishAnswer); without it the answer is finished here. */
  onFinishAnswer?(value: string | null, opts?: ApplyOptions): void
  /** Told when typing in a prompt line or an answer starts and has ended, with the key that makes one undo step of what is done meanwhile. */
  onTyping?(key: string, on: boolean): void
  children: ReactNode
}

/** The thing seen in front where a press is; the layers that selected things are held by are not seen. */
function seenAt(e: { clientX: number; clientY: number }): HTMLElement | null {
  const on = document.elementsFromPoint?.(e.clientX, e.clientY).find((n) => !n.closest('[data-front]') && n.closest('[data-testid="el"]'))
  return on?.closest<HTMLElement>('[data-testid="el"]') ?? null
}

export function ElementBox({ el, pageId, scale, selected, group = null, picking = false, covered, keepShape = false, lineUp = false, drawing = false, dim, autoEdit = false, onAutoEdit, onEditText, onSelect, onToggle = onSelect, onFinishAnswer, onTyping, children }: Props) {
  const { apply, book } = useBook()
  const touch = useTouch()
  const root = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const [preview, setPreview] = useState<{ box: Box; rotation: number } | null>(null)
  const [editing, setEditing] = useState(false)
  useEffect(() => { if (autoEdit) { if (onEditText) onEditText(); else setEditing(true); onAutoEdit?.() } }, [autoEdit]) // eslint-disable-line react-hooks/exhaustive-deps
  const locked = isPanoramaHalf(el)
  const way = useWay(selected && group && !locked ? pageId : null)
  const box = preview?.box ?? (way ? { ...el.box, x: el.box.x + way.dx, y: el.box.y + way.dy } : el.box)
  const rotation = preview?.rotation ?? el.rotation

  // A second finger ends what the first was doing.
  useEffect(() => {
    const cancel = () => { letGo(); setPreview(null) }
    window.addEventListener(CANCEL, cancel)
    return () => { window.removeEventListener(CANCEL, cancel); letGo() }
  }, [pageId]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Ends the gesture, and what is shown of it but the preview. */
  function letGo() {
    if (gesture.current?.active) { noteDragging(false); showMarks(pageId, null); if (gesture.current.group) showWay(pageId, null) }
    gesture.current = null
  }

  function capture(e: PointerEvent<HTMLElement>) {
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* synthetic pointer */ }
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || editing || drawing) return
    if (isFinger(e) && !selected) return // a tap selects it (see useStageGestures); a finger drags only what is selected
    const key = !isFinger(e) && isAdding(e), add = picking || key
    // A press that adds is on what is seen there, which may lie on this one: its layer in front is only there to hold it by.
    const seen = key && under ? seenAt(e) : null
    if (seen && seen !== root.current) { e.stopPropagation(); seen.dispatchEvent(new window.PointerEvent('pointerdown', e.nativeEvent)); return }
    e.stopPropagation()
    // With a key it is added by a click only: as a drag it is moved by itself, which is what holding Ctrl beforehand is for.
    const alone = key && !picking && !selected && !locked
    // One of several, or one that is to be taken out, may be what they are dragged by: then nothing is chosen.
    const click = alone ? onToggle : !selected ? undefined : add ? onToggle : group ? onSelect : undefined
    if (!click) { if (add) onToggle(); else onSelect() }
    root.current?.focus({ preventScroll: true })
    if (locked) { click?.(); return } // selects, but a panorama half cannot be dragged
    capture(e)
    gesture.current = { click, alone, id: e.pointerId, kind: 'move', x0: e.clientX, y0: e.clientY, px: e.clientX, py: e.clientY, active: false }
  }

  type Start = { kind: 'rotate'; cx: number; cy: number; from: number } | { kind: 'resize'; corner: Corner; x0: number; y0: number }
  function startHandle(e: PointerEvent<HTMLDivElement>, g: Start) {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    capture(e)
    gesture.current = { ...g, id: e.pointerId, px: e.clientX, py: e.clientY, active: false }
  }

  function next(e: PointerEvent<HTMLElement>): { box: Box; rotation: number } | null {
    const g = gesture.current
    if (!g || e.pointerId !== g.id) return null
    if (!g.active && Math.hypot(e.clientX - g.px, e.clientY - g.py) < (isFinger(e) && g.kind === 'move' ? TAP_SLOP : DRAG_THRESHOLD_PX)) return null // a handle is held on purpose
    if (!g.active) {
      g.active = true
      noteDragging(true)
      if (g.alone) onSelect()
      if (g.kind === 'move' && group) g.group = group // as it is by now: the press may have added this one
    }
    if (g.kind === 'move') {
      let dx = (e.clientX - g.x0) / scale, dy = (e.clientY - g.y0) / scale
      if (free(e) || (g.alone && e.shiftKey)) showMarks(pageId, null)
      else {
        g.move ??= startMove(around(moved(g).map(seenBox)), beside(g).others, beside(g).paper, catchMm(scale))
        const held = g.move(dx, dy)
        showMarks(pageId, held.marks)
        dx = held.dx; dy = held.dy
      }
      return { box: { ...el.box, x: el.box.x + dx, y: el.box.y + dy }, rotation: el.rotation }
    }
    if (g.kind === 'rotate') {
      let a = pointerAngle(g.cx, g.cy, e.clientX, e.clientY) - g.from
      if (a <= -180) a += 360
      a = e.shiftKey ? round(a, 15) : round(a, 0.5)
      if (isFinger(e)) a = settle(a)
      return { box: el.box, rotation: a === -180 ? 180 : a }
    }
    const dx = (e.clientX - g.x0) / scale, dy = (e.clientY - g.y0) / scale
    if (el.type === 'qr') {
      // Codes always keep their shape (Shift has no effect). The code stays square: the width follows the drag and the height comes from it; the far corner stays put.
      const sized = qrResizeBox(el, resizeBox(el.box, el.rotation, g.corner, dx, dy, true))
      return { box: caught(e, g, g.corner, pinCorner(el.box, el.rotation, g.corner, sized.w, sized.h), (w) => qrResizeBox(el, { ...el.box, w })), rotation: el.rotation }
    }
    const keep = e.shiftKey || (isFinger(e) && keepShape) || el.type === 'piece' || el.type === 'doodle'
    return { box: caught(e, g, g.corner, resizeBox(el.box, el.rotation, g.corner, dx, dy, keep), keep ? (w) => ({ w, h: (w * el.box.h) / el.box.w }) : null), rotation: el.rotation }
  }

  const free = (e: PointerEvent<HTMLElement>) => !lineUp || e.ctrlKey || e.metaKey || e.altKey
  const moved = (g: Gesture): Element[] => (g.group ? book.pages.find((p) => p.id === pageId)!.elements.filter((x) => g.group!.includes(x.id) && !isPanoramaHalf(x)) : [el])
  const beside = (g: Gesture) => { const all = moved(g); return besideOn(book, pageId, all.map((x) => x.id), all.some((x) => x.type === 'photo')) }
  /** The box as a resize leaves it, on the lines that hold it. */
  function caught(e: PointerEvent<HTMLElement>, g: Gesture, corner: Corner, raw: Box, shape: Shape | null): Box {
    if (free(e)) { showMarks(pageId, null); return raw }
    g.resize ??= startResize(el.box, el.rotation, corner, beside(g).others, beside(g).paper, catchMm(scale), MIN_SIZE_MM)
    const held = g.resize(raw, shape)
    showMarks(pageId, held.marks)
    return held.box
  }

  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const p = next(e)
    if (!p) return
    if (gesture.current?.group) showWay(pageId, { dx: p.box.x - el.box.x, dy: p.box.y - el.box.y })
    else setPreview(p)
  }

  function onPointerUp(e: PointerEvent<HTMLElement>) {
    const g = gesture.current
    if (e.pointerId !== g?.id) return
    const p = next(e)
    letGo()
    setPreview(null)
    if (!g || !p) { if (g?.click && !g.active) g.click(); return }
    if (g.kind === 'move') {
      const dx = p.box.x - el.box.x, dy = p.box.y - el.box.y
      if (dx || dy) apply(moveElements(pageId, g.group ?? [el.id], dx, dy))
    } else if (g.kind === 'rotate') {
      if (p.rotation !== el.rotation) apply(updateElement(pageId, el.id, { rotation: p.rotation }))
    } else if (p.box.w !== el.box.w || p.box.h !== el.box.h) {
      apply(updateElement(pageId, el.id, { box: p.box }))
    }
  }

  const canEditInline = el.type === 'text' || (el.type === 'photo' && el.frame === 'polaroid' && el.role !== 'crew-face')

  // By finger the handles are larger than they look, and further out on a small thing. The rotate handle goes beyond
  // them, under the thing where there is no page above it.
  const outX = touch ? handleOut(box.w * scale) : 0, outY = touch ? handleOut(box.h * scale) : 0
  const away = HANDLE_HIT + outY
  const turnAt = touch ? rotateSide(box, rotation, scale, book.trim, away) : 'top'

  // A turned box is a layer of its own, which its handles can't leave to be over what covers it. So the box is left as it
  // is, and what is in it is turned.
  const under = selected && !locked && !!covered?.({ box, rotation }, way), turn = rotation ? `rotate(${rotation}deg)` : undefined

  const handle = (corner: Corner) => {
    const [sx, sy] = CORNER_SIGN[corner]
    const px = touch ? HANDLE_HIT : HANDLE_PX, x = -px / 2 - outX, y = -px / 2 - outY
    return (
      <div key={corner} data-handle={corner}
        onPointerDown={(e) => startHandle(e, { kind: 'resize', corner, x0: e.clientX, y0: e.clientY })}
        onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        style={{
          position: 'absolute', width: px, height: px, ...(touch ? HIT : { background: '#fff', border: '1.5px solid #2f6fd6', borderRadius: 2 }),
          left: sx < 0 ? x : undefined, right: sx > 0 ? x : undefined,
          top: sy < 0 ? y : undefined, bottom: sy > 0 ? y : undefined,
          cursor: corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize', touchAction: 'none', boxSizing: 'border-box',
        }}>{touch && <span aria-hidden="true" style={{ ...LOOK, borderRadius: 3 }} />}</div>
    )
  }

  return (
    <div ref={root} className="tb-el" tabIndex={0} role="button" aria-label={`${el.type === 'piece' ? PIECE_LABEL[el.kind] : el.type === 'doodle' ? 'Doodle' : el.type === 'qr' ? 'QR code' : el.type} element`} aria-pressed={selected}
      data-testid="el" data-id={el.id} data-type={el.type} data-selected={selected || undefined} data-locked={locked || undefined}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={(e) => { if (e.pointerId === gesture.current?.id) { letGo(); setPreview(null) } }}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && !drawing) { e.preventDefault(); if (picking || isAdding(e)) onToggle(); else onSelect() } }}
      // A click that no pointer made is a screen reader's.
      onClick={(e) => { if (e.detail === 0 && !drawing && !editing && e.nativeEvent.isTrusted) { if (picking) onToggle(); else onSelect() } }}
      onDoubleClick={(e) => { if (picking || isAdding(e)) return; if (onEditText) { e.stopPropagation(); onEditText() } else if (canEditInline) { e.stopPropagation(); setEditing(true) } }}
      style={{
        ...boxStyle(box, rotation, scale), cursor: editing ? 'text' : locked ? 'pointer' : 'move', touchAction: 'none',
        pointerEvents: drawing || under ? 'none' : undefined, ...(under ? { transform: undefined } : {}),
        // A half's box spans both pages: cut its hit area at its own page, so it does not cover the neighbour's elements.
        // Its selection ring is drawn separately (below), inside that cut.
        ...(locked ? { clipPath: trimClipPath(box, rotation, book.trim, scale) } : {}),
        boxShadow: selected && !locked && !under ? RING : undefined, zIndex: selected && !locked && !under ? 1 : undefined,
      }}>
      <TrimClip box={box} rotation={rotation} trim={book.trim} scale={scale} dim={dim} turn={under ? turn : undefined}>{children}</TrimClip>
      {/* Several are not held by a layer in front: a press takes what is seen, and this one where it is seen. */}
      {under && <div data-hit="" style={{ position: 'absolute', inset: 0, transform: turn, pointerEvents: drawing ? 'none' : 'auto' }} />}
      {selected && locked && (
        // The half's box runs into the bleed and the other page; the ring hugs the part on this page (box meets trim).
        <div data-testid="half-ring" style={{
          position: 'absolute', pointerEvents: 'none', boxSizing: 'border-box', boxShadow: 'inset 0 0 0 1.5px #2f6fd6',
          left: Math.max(0, -box.x) * scale, top: Math.max(0, -box.y) * scale,
          width: (Math.min(box.w, book.trim.w - box.x) - Math.max(0, -box.x)) * scale,
          height: (Math.min(box.h, book.trim.h - box.y) - Math.max(0, -box.y)) * scale,
        }} />
      )}
      {(selected || editing) && (
        // What is held is over everything on the page, also where the thing itself is behind another.
        <div data-front="" style={{ position: 'absolute', inset: 0, ...(under ? { zIndex: 1, transform: turn, boxShadow: RING, pointerEvents: drawing || group ? 'none' : 'auto' } : {}) }}>
          {editing && <InlineEditor el={el} scale={scale} theme={book.theme} lang={langOf(book)} onTyping={el.type === 'text' && (el.role === 'prompt' || el.role === 'prompt-answer') ? onTyping : undefined} onDone={(v, opts) => {
            setEditing(false)
            if (el.type === 'text' && el.role === 'prompt-answer') {
              if (onFinishAnswer) onFinishAnswer(v, opts)
              else apply(finishAnswer(pageId, el.id, v))
              return
            }
            if (v === null) return
            if (el.type === 'text') apply(updateElement(pageId, el.id, { text: v }), opts)
            if (el.type === 'photo') apply(updateElement(pageId, el.id, { caption: v }), opts)
          }} />}
          {!editing && !locked && !group && (
            <>
              {(['nw', 'ne', 'sw', 'se'] as Corner[]).map(handle)}
              <div data-handle="rotate" title="Rotate (Shift snaps to 15°)"
                onPointerDown={(e) => {
                  const r = root.current!.getBoundingClientRect()
                  startHandle(e, { kind: 'rotate', cx: r.left + r.width / 2, cy: r.top + r.height / 2, from: turnAt === 'bottom' ? 180 : 0 })
                }}
                onPointerMove={onPointerMove} onPointerUp={onPointerUp}
                style={{
                  position: 'absolute', left: '50%', cursor: 'grab', touchAction: 'none', boxSizing: 'border-box',
                  ...(touch
                    ? { ...HIT, width: HANDLE_HIT, height: HANDLE_HIT, marginLeft: -HANDLE_HIT / 2, [turnAt]: -away - HANDLE_HIT / 2 }
                    : { top: -28, width: 14, height: 14, marginLeft: -7, borderRadius: '50%', background: '#fff', border: '1.5px solid #2f6fd6' }),
                }}>{touch && <span aria-hidden="true" style={{ ...LOOK, borderRadius: '50%' }} />}</div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** The caption textarea's type, matching the drawn caption (captionLook) for the book's style. */
function captionEditCss(theme: StyleId, scale: number) {
  const cap = captionLook(theme)
  return { ...textCss({ font: cap.font, sizePt: 0, color: cap.color, align: 'center' }, scale), fontSize: cap.sizeMm * scale }
}

/**
 * Textarea over the text (or the polaroid's caption strip). Blur commits, Escape cancels; in a writing prompt's answer
 * Escape keeps what was typed (and, with nothing typed, lets a never-written answer go), and the box scrolls. `onDone` gets
 * null when the words are as they were when it opened: an answer is then not laid out anew, which could change its size.
 */
function InlineEditor({ el, scale, theme, lang, onTyping, onDone }: { el: Element; scale: number; theme: StyleId; lang: string; onTyping?(key: string, on: boolean): void; onDone(v: string | null, opts: ApplyOptions): void }) {
  const initial = el.type === 'text' ? el.text : el.type === 'photo' ? el.caption ?? '' : ''
  const [first] = useState(initial), [key] = useState(() => `typing:${uid()}`)
  const [v, setV] = useState(initial)
  const done = useRef(false)
  const finish = (r: string | null) => { if (!done.current) { done.current = true; onDone(r === first ? null : r, { mergeKey: key, gesture: true }) } }
  useEffect(() => { onTyping?.(key, true); return () => onTyping?.(key, false) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const isCaption = el.type === 'photo'
  const isAnswer = el.type === 'text' && el.role === 'prompt-answer'
  const style = el.type === 'text'
    ? { ...textCss({ ...el, text: v }, scale), inset: 0 }
    : { ...captionEditCss(theme, scale),
      lineHeight: 1, left: POLAROID_INSET.side * scale, right: POLAROID_INSET.side * scale, bottom: 0, height: POLAROID_INSET.bottom * scale } // as the caption
  return (
    <textarea autoFocus lang={lang} value={v} aria-label={isCaption ? 'Caption' : 'Text'} placeholder={isAnswer ? 'Start writing…' : undefined} maxLength={LIMITS.stringChars}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => finish(v)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (!lookKey(e)) e.stopPropagation() // bold and italic are the Editor's, also while typing
        if (e.key === 'Escape') finish(isAnswer && v.trim() !== '' ? v : null)
        else if (e.key === 'Enter' && (isCaption || e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(v) }
      }}
      style={{ ...style, position: 'absolute', margin: 0, padding: 0, border: '1px dashed #2f6fd6', background: '#fffefacc', resize: 'none', outline: 'none', boxSizing: 'border-box', overflow: 'hidden', ...(isAnswer ? { overflowY: 'auto' } : {}) }} />
  )
}
