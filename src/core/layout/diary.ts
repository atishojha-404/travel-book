import { groupByDay, correctedTime, type MediaItem } from '../media'
import { uid, type Book, type Box, type CoverDesign, type CrewMember, type Element, type IllustrationId, type Page, type TextRole } from '../model'
import { FULL_MONTHS, MONTHS, shortDate } from '../dates'
import { CLOTH_COLOURS, LINE_HEIGHT, PT_TO_MM } from '../style'
import { safeBox } from '../units'
import { STYLES, backFor, coverPaper, currentCover, hash, pickTapeColor, roleDefault, sizeFactor, stylePaper } from '../styles'
import { paperOf } from '../ops'
import { padToMultipleOf4, pageSide } from './spreads'
import { fillBackCover } from './backCover'

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>
type TapeEl = Extract<Element, { type: 'tape' }>
/** What a polaroid needs of a photo: its id, and its size when known (for a centre-square crop). */
type PhotoItem = Pick<MediaItem, 'id'> & Partial<Pick<MediaItem, 'width' | 'height' | 'orientation'>>

// Card height / width. With the polaroid insets (3 mm sides and top, 12 mm caption strip) the picture window is
// a little taller than wide (84 x 93 mm on a 90 mm card); the photo is cover-fitted into it.
export const POLAROID_ASPECT = 1.2
/** Size of the cover's corner stickers, and their inset from the safe box's corners (mm). */
export const COVER_STICKER_MM = 18
export const COVER_STICKER_MARGIN_MM = 3
export const MAX_CREW = 16

/** Axis-aligned bounding box of a box rotated (degrees, clockwise) about its centre. */
export function rotatedBounds(box: Box, rotationDeg: number): Box {
  const r = (rotationDeg * Math.PI) / 180
  const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r))
  const w = box.w * c + box.h * s, h = box.w * s + box.h * c
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

/** Stable tilt in 2..6 degrees, sign and size both derived from the photo id. */
export const tiltFor = (id: string): number => {
  const h = hash(id)
  return (h & 1 ? 1 : -1) * (2 + ((h >>> 1) % 4000) / 1000)
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const isoDate = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
const parts = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return { y, m: m - 1, d } }

/** Draft caption of a day's photos ("Day 2 · 6 Nov"); the user rewrites it. */
const dayCaption = (day: number, iso: string): string => { const p = parts(iso); return `Day ${day} · ${p.d} ${MONTHS[p.m]}` }

export function formatRange([a, b]: [string, string]): string {
  const s = parts(a), e = parts(b)
  if (a === b) return `${s.d} ${FULL_MONTHS[s.m]} ${s.y}`
  if (s.y === e.y && s.m === e.m) return `${s.d} – ${e.d} ${FULL_MONTHS[s.m]} ${s.y}`
  if (s.y === e.y) return `${s.d} ${MONTHS[s.m]} – ${e.d} ${MONTHS[e.m]} ${s.y}`
  return `${s.d} ${MONTHS[s.m]} ${s.y} – ${e.d} ${MONTHS[e.m]} ${e.y}`
}

/**
 * Generated text in the book's style: the font and colour its style (and cover design) give the role, and
 * `diarySizePt` scaled for that font. `role` null is role-less generated text (heading font, ink).
 */
export function text(book: Book, box: Box, t: string, role: TextRole | null, diarySizePt: number, extra: Partial<TextEl> = {}, coverDesign?: CoverDesign): TextEl {
  const { font, color } = roleDefault(book.theme, coverDesign ?? currentCover(book), role, coverDesign !== undefined ? 'cover' : 'inside')
  return {
    id: uid(), type: 'text', box, rotation: 0, text: t, font, sizePt: diarySizePt * sizeFactor(role, font), color, align: 'center',
    ...(role ? { role } : {}), ...extra,
  }
}

/** A generated page with the style's paper for its kind. */
const page = (book: Book, kind: Page['kind'], elements: Element[], day?: number): Page =>
  ({ id: uid(), kind, ...stylePaper(book.theme, kind), elements, ...(day !== undefined ? { day } : {}) })

/** Centre-square crop (fractions) of a photo, honouring EXIF orientation. */
function squareCrop(item: PhotoItem | undefined): Box {
  if (!item || !item.width || !item.height) return { x: 0, y: 0, w: 1, h: 1 }
  const o = item.orientation ?? 1
  const swap = o >= 5 && o <= 8
  const w = swap ? item.height : item.width, h = swap ? item.width : item.height
  return w >= h ? { x: (1 - h / w) / 2, y: 0, w: h / w, h: 1 } : { x: 0, y: (1 - w / h) / 2, w: 1, h: w / h }
}

export const TAPE_H = 7

/**
 * Where a polaroid at rotation `rot` sits in a cell: as large as fits (rotated bounds included, at most `maxW`
 * wide), leaving room above for its tape. `cx`, `cy` are the box's centre.
 */
export function polaroidFit(cell: Box, rot: number, maxW: number): { box: Box; cx: number; cy: number } {
  const margin = TAPE_H / 2 + 1 // tape pokes above the top edge
  const avail = { x: cell.x, y: cell.y + margin, w: cell.w, h: cell.h - margin }
  const r = (Math.abs(rot) * Math.PI) / 180
  const c = Math.cos(r), s = Math.sin(r)
  const w = Math.max(1, Math.min(maxW, avail.w / (c + POLAROID_ASPECT * s), avail.h / (s + POLAROID_ASPECT * c)))
  const h = w * POLAROID_ASPECT
  const cx = avail.x + avail.w / 2, cy = avail.y + avail.h / 2
  return { box: { x: cx - w / 2, y: cy - h / 2, w, h }, cx, cy }
}

/** Top-centre of a w x h box centred on (cx, cy) and rotated `rot` degrees about its centre. */
export function topCentre(cx: number, cy: number, h: number, rot: number): { x: number; y: number } {
  const rr = (rot * Math.PI) / 180
  return { x: cx + (h / 2) * Math.sin(rr), y: cy - (h / 2) * Math.cos(rr) }
}

/** Box and rotation of the tape on the top edge of a w x h photo centred on (cx, cy) at rotation `rot`. */
export function tapeFit(cx: number, cy: number, w: number, h: number, rot: number): { box: Box; rotation: number } {
  const top = topCentre(cx, cy, h, rot)
  const tw = w * 0.4
  return { box: { x: top.x - tw / 2, y: top.y - TAPE_H / 2, w: tw, h: TAPE_H }, rotation: rot * 0.5 - Math.sign(rot) * 3 }
}

/** A polaroid fitted (rotated bounds included) in the cell, with tape on its top edge; tilted by tiltFor unless `rot` is given. */
export function polaroid(book: Book, cell: Box, item: PhotoItem, maxW: number, caption = '', rot = tiltFor(item.id)): [PhotoEl, TapeEl] {
  const { box, cx, cy } = polaroidFit(cell, rot, maxW)
  const photo: PhotoEl = { id: uid(), type: 'photo', box, rotation: rot, photoId: item.id, crop: squareCrop(item), frame: 'polaroid', caption }
  const tapeId = uid()
  const tape: TapeEl = { id: tapeId, type: 'tape', ...tapeFit(cx, cy, box.w, box.h, rot), color: pickTapeColor(book.theme, tapeId) }
  return [photo, tape]
}

/** Split an area into 1, 2 or 3 cells for the one / two / three templates. */
export function cellsFor(n: 1 | 2 | 3, a: Box): Box[] {
  if (n === 1) return [a]
  if (n === 2) {
    return a.h >= a.w
      ? [{ ...a, h: a.h / 2 }, { ...a, y: a.y + a.h / 2, h: a.h / 2 }]
      : [{ ...a, w: a.w / 2 }, { ...a, x: a.x + a.w / 2, w: a.w / 2 }]
  }
  const top = { ...a, h: a.h / 2 }
  const hw = a.w / 2, y = a.y + a.h / 2
  return [top, { x: a.x, y, w: hw, h: a.h / 2 }, { x: a.x + hw, y, w: hw, h: a.h / 2 }]
}

/** Chunk into pages of up to 3, avoiding a lonely single photo after a full page. */
function chunk<T>(xs: T[]): T[][] {
  const out: T[][] = []
  let i = 0
  while (i < xs.length) {
    const left = xs.length - i
    const n = left === 4 ? 2 : Math.min(3, left)
    out.push(xs.slice(i, i + n)); i += n
  }
  return out
}

export interface CoverOptions { clothColor?: string; illustration?: IllustrationId }

/** Where a cover design puts the title, the dates and the hero polaroid (null: the design has no polaroid). */
export function coverSpots(book: Book, design: CoverDesign, hasDates: boolean): { title: Box; dates: Box; hero: { cell: Box; maxW: number } | null } {
  const s = safeBox(book, 'right')
  const titleH = Math.min(30, s.h * 0.16)
  const dh = hasDates ? Math.min(12, s.h * 0.07) : 0
  const block = titleH + dh
  // The block's top: kraft as today; cloth near the top; photo centred in the band; illustrated centred in the top third.
  let y = s.y + 2
  if (design === 'cloth') y = s.y + Math.max(2, s.h * 0.06)
  else if (design === 'photo' || design === 'illustrated') {
    const bottom = Math.max(s.y + block, Math.min(s.y + s.h, book.trim.h * (design === 'photo' ? 0.32 : 1 / 3)) - 2)
    y = s.y + Math.max(0, (bottom - s.y - block) / 2)
  }
  const title = { x: s.x, y, w: s.w, h: titleH }
  const dates = { x: s.x, y: y + titleH, w: s.w, h: Math.min(12, s.h * 0.07) }
  const top = y + block
  if (design === 'photo') return { title, dates, hero: null }
  const gap = design === 'kraft' ? 2 : 4
  const maxW = design === 'kraft' ? Infinity : design === 'cloth' ? 70 : 60
  return { title, dates, hero: { cell: { x: s.x, y: top + gap, w: s.w, h: s.y + s.h - top - gap }, maxW } }
}

/** The hero polaroid (role 'cover-hero') and its tape in a design's spot; null when the design has no polaroid. */
export function coverHero(book: Book, design: CoverDesign, item: PhotoItem, hasDates: boolean): [PhotoEl, TapeEl] | null {
  const spot = coverSpots(book, design, hasDates).hero
  if (!spot) return null
  const [p, tape] = polaroid(book, spot.cell, item, spot.maxW)
  return [{ ...p, role: 'cover-hero' }, tape]
}

export function layoutCover(book: Book, hero: MediaItem | undefined, design: CoverDesign, opts: CoverOptions = {}): Page {
  const s = safeBox(book, 'right')
  const els: Element[] = []
  const spots = coverSpots(book, design, !!book.dateRange)
  els.push(text(book, spots.title, book.title, 'title', Math.min(48, spots.title.h * 2.2), {}, design))
  if (book.dateRange) {
    els.push(text(book, spots.dates, formatRange(book.dateRange), 'dates', Math.min(24, spots.dates.h * 2), {}, design))
  }
  if (hero) {
    const h = coverHero(book, design, hero, !!book.dateRange)
    if (h) els.push(...h)
  }
  // A couple of stickers in the bottom corners, stuck over the hero's edge.
  const st = COVER_STICKER_MM, m = COVER_STICKER_MARGIN_MM
  els.push(
    { id: uid(), type: 'sticker', stickerId: 'tw:1f3d4', rotation: -10, box: { x: s.x + m, y: s.y + s.h - st - m, w: st, h: st } },
    { id: uid(), type: 'sticker', stickerId: 'tw:1f4f7', rotation: 12, box: { x: s.x + s.w - st - m, y: s.y + s.h - st - m, w: st, h: st } },
  )
  const paper = coverPaper({ design, clothColor: opts.clothColor ?? CLOTH_COLOURS.charcoal }, hero?.id)
  return { id: uid(), kind: 'cover', ...paperOf(paper), elements: els, ...(design === 'illustrated' ? { illustration: opts.illustration ?? 'mountains' } : {}) }
}

/**
 * Where member `i` of `count` sits in the crew grid over `area`: 3 to a row, a short last row centred. The face is a
 * d x d square at the top of the cell, then the name row, then the second row (nickname or award; 0 high when absent).
 * `cell` is the member's whole cell.
 */
export function crewCell(area: Box, count: number, i: number, second: boolean): { cell: Box; face: Box; name: Box; second: Box } {
  const rows = Math.ceil(count / 3)
  const cw = area.w / 3, ch = area.h / rows
  const r = Math.floor(i / 3), c = i % 3
  const inRow = Math.min(3, count - r * 3)
  const cell = { x: area.x + (area.w - cw * inRow) / 2 + c * cw, y: area.y + r * ch, w: cw, h: ch }
  const nameH = Math.min(8, ch * 0.2), nickH = second ? Math.min(6, ch * 0.15) : 0
  const d = Math.max(4, Math.min(cell.w * 0.85, ch - nameH - nickH - 2, 40))
  const fx = cell.x + (cell.w - d) / 2
  const ty = cell.y + 1 + d + 1
  return {
    cell,
    face: { x: fx, y: cell.y + 1, w: d, h: d },
    name: { x: cell.x, y: ty, w: cell.w, h: nameH },
    second: { x: cell.x, y: ty + nameH, w: cell.w, h: nickH },
  }
}

/** A crew member's face photo (role 'crew-face') in `box`. */
export const crewFace = (m: CrewMember & { facePhotoId: string }, box: Box): PhotoEl =>
  ({ id: uid(), type: 'photo', box, rotation: 0, photoId: m.facePhotoId, crop: m.faceCrop ?? { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', role: 'crew-face' })

export function layoutCrewPage(book: Book): Page {
  const s = safeBox(book, 'left')
  const els: Element[] = []
  const headH = 12
  els.push(text(book, { x: s.x, y: s.y, w: s.w - 30, h: headH }, 'Who was on this trip', 'title', 26, { align: 'left' }))
  const year = book.dateRange ? book.dateRange[0].slice(0, 4) : null
  els.push({ id: uid(), type: 'stamp', box: { x: s.x + s.w - 24, y: s.y + 1, w: 22, h: 10 }, rotation: 4, lines: year ? ['CREW', year] : ['CREW'], color: STYLES[book.theme].stamp.at(-1)! })

  const crew = book.crew.slice(0, MAX_CREW)
  if (crew.length) {
    const area = { x: s.x, y: s.y + headH + 3, w: s.w, h: s.h - headH - 3 }
    crew.forEach((m, i) => {
      const at = crewCell(area, crew.length, i, !!m.nickname)
      if (m.facePhotoId) els.push(crewFace({ ...m, facePhotoId: m.facePhotoId }, at.face))
      els.push(text(book, at.name, m.name, 'crew-name', Math.max(6, at.name.h * 2.2)))
      if (m.nickname) els.push(text(book, at.second, m.nickname, 'crew-nickname', Math.max(5, at.second.h * 2)))
    })
  }
  return page(book, 'crew', els)
}

export const DEDICATION_NOTE_MAX = 400

/** Line height used by the estimate: deliberately above the real LINE_HEIGHT, so the estimate errs on the tall side. */
const ESTIMATE_LINE_HEIGHT = LINE_HEIGHT + 0.15

/**
 * Conservative (tall) estimate of text wrapped to a width: greedy word wrap on spaces, average glyph width
 * 0.5 em, line height ESTIMATE_LINE_HEIGHT. Over-long words are split across lines.
 */
export function estimateTextHeightMm(text: string, sizePt: number, widthMm: number): number {
  const em = sizePt * PT_TO_MM
  const cpl = Math.max(1, Math.floor(widthMm / (em * 0.5)))
  let lines = 0
  for (const para of text.split('\n')) {
    let len = 0, n = 1
    for (const word of para.split(' ').filter(Boolean)) {
      let w = word.length
      while (w > cpl) { // split a word longer than a line
        if (len > 0) { n++; len = 0 }
        w -= cpl; n++
      }
      if (len === 0) len = w
      else if (len + 1 + w <= cpl) len += 1 + w
      else { n++; len = w }
    }
    lines += n
  }
  return lines * em * ESTIMATE_LINE_HEIGHT
}

export function layoutDedicationPage(book: Book, member: CrewMember | null): Page {
  const s = safeBox(book, 'right')
  const els: Element[] = []
  const note = member?.note?.trim()
  const author = book.author.trim()
  const labelH = 12, nameH = 20, sigH = author ? 12 : 0, gap = 6
  // The note starts at 16 pt in Kalam, scaled for the style's body font.
  let noteSize = 16 * sizeFactor('dedication-note', STYLES[book.theme].bodyFont)
  let noteH = 0
  if (note) {
    noteH = Math.min(40, s.h * 0.25)
    // Shrink to fit, 10 pt minimum; DEDICATION_NOTE_MAX keeps even that within the box.
    while (noteSize > 10 && estimateTextHeightMm(note, noteSize, s.w) > noteH) noteSize = Math.max(10, noteSize - 1)
  }
  // The signature row (and the gap above it) only exists when there is an author to sign.
  const sigBlock = author ? sigH : -gap
  const total = member
    ? labelH + nameH + gap + (note ? noteH + gap : 0) + sigBlock
    : nameH + gap + sigBlock
  let y = s.y + Math.max(0, (s.h - total) / 2)
  const row = (h: number): Box => ({ x: s.x, y, w: s.w, h })
  if (member) {
    els.push(text(book, row(labelH), 'This copy belongs to', null, 22)); y += labelH
    els.push(text(book, row(nameH), member.name, 'dedication-name', 40)); y += nameH + gap
    if (note) { els.push(text(book, row(noteH), note, 'dedication-note', 16, { sizePt: noteSize })); y += noteH + gap }
  } else {
    els.push(text(book, row(nameH), 'This book belongs to the crew', 'dedication-name', 34)); y += nameH + gap
  }
  if (author) els.push(text(book, row(sigH), `— ${author}`, 'dedication-signature', 22, { align: 'right' }))
  return page(book, 'dedication', els)
}

/** A photo added by hand: an upright polaroid of the whole photo (cover-fit), centred in the page's safe box. */
export function photoForPage(book: Book, pageIndex: number, photoId: string): PhotoEl {
  const s = safeBox(book, pageSide(pageIndex))
  const w = Math.max(1, Math.min(90, s.w * 0.6, (s.h * 0.8) / POLAROID_ASPECT))
  const h = w * POLAROID_ASPECT
  return {
    id: uid(), type: 'photo', box: { x: s.x + (s.w - w) / 2, y: s.y + (s.h - h) / 2, w, h }, rotation: 0,
    photoId, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: '',
  }
}

export function autoLayout(book: Book, items: MediaItem[]): Book {
  const byId = new Map(items.map((i) => [i.id, i]))
  const picked = new Set(book.picks)
  const offsets = book.cameraOffsetsMin

  // Date range spans every dated item, picked or not.
  const times = items.map((i) => correctedTime(i, offsets)).filter((d): d is Date => d !== null).map((d) => d.getTime()).sort((a, b) => a - b)
  const dateRange: Book['dateRange'] = times.length ? [isoDate(new Date(times[0])), isoDate(new Date(times[times.length - 1]))] : null
  let next: Book = { ...book, dateRange }

  const days = groupByDay(items.filter((i) => picked.has(i.id)), offsets).filter((g) => g.date !== 'undated' && g.items.length)
  const hero = days[0]?.items[0]

  // The cover design and its options are book-level and survive a re-layout; the cloth colour lives on the cover page.
  let design = currentCover(book)
  // A photo cover needs a photo: with no hero, fall back to kraft so there is never a photo background without one.
  if (design === 'photo' && !hero) { design = 'kraft'; next = { ...next, cover: { design: 'kraft' } } }
  const oldCover = book.pages.find((p) => p.kind === 'cover')
  const opts: CoverOptions = {
    clothColor: oldCover?.background === 'cloth' ? oldCover.paperColor : undefined,
    illustration: book.cover?.illustration,
  }
  const cover = layoutCover(next, hero, design, opts)
  const pages: Page[] = [cover, layoutCrewPage(next), layoutDedicationPage(next, null)]
  for (const g of days) {
    chunk(g.items).forEach((group, pi) => {
      const side = pageSide(pages.length)
      const s = safeBox(next, side)
      const els: Element[] = []
      let area = s
      if (pi === 0) {
        const hh = 12
        els.push(text(next, { x: s.x, y: s.y, w: s.w, h: hh }, `Day ${g.day} · ${shortDate(g.date)}`, 'day-heading', 26, { align: 'left' }))
        area = { x: s.x, y: s.y + hh + 2, w: s.w, h: s.h - hh - 2 }
      }
      const cells = cellsFor(group.length as 1 | 2 | 3, area)
      group.forEach((it, i) => els.push(...polaroid(next, cells[i], byId.get(it.id)!, 90, dayCaption(g.day, g.date))))
      pages.push(page(next, 'content', els, g.day))
    })
  }
  pages.push({ id: uid(), kind: 'back', ...paperOf(backFor({ design, clothColor: cover.paperColor })), elements: [] })
  // The back is filled once the pages are padded, so it is laid out for the side it ends up on.
  return fillBackCover(items)({ ...next, pages: padToMultipleOf4(pages, stylePaper(next.theme, 'notes')) })
}
