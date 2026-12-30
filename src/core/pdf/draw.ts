// Draws pages and elements onto pdf-lib pages, using the same values as the on-screen renderers
// (src/core/style.ts). Each element is drawn in its own frame: pushGraphicsState → translate to the
// element centre, rotate, translate back → draw → pop. Inside the frame the units are pt, the origin
// is the box's bottom-left corner and y points up (PDF convention).
import {
  LineCapStyle, LineJoinStyle, PDFDocument, PDFPage, appendBezierCurve, clip, closePath, concatTransformationMatrix, endPath, fill, lineTo, moveTo,
  popGraphicsState, pushGraphicsState, rectangle, rgb, setFillingColor, setLineJoin, setLineWidth, setStrokingColor, stroke, type Color, type PDFImage, type PDFOperator,
} from 'pdf-lib'
import { ILLUSTRATION_LABEL, illustrationBox } from '../illustrations'
import { strokePath, strokeWidthMm } from '../doodle'
import { graphemes } from '../graphemes'
import type { Book, Box, DoodleEl, Element, FilterId, FontId, IllustrationId, Page, PatternId, QrEl } from '../model'
import { langOf, photoMissing } from '../lang'
import type { PageMark } from '../layout/pageNumbers'
import { icon, pieceParts } from '../pieces'
import { fitSlot } from '../pieceText'
import { DOT_DIAMETER_MM, WEAVE_PITCH_MM, WEAVE_WIDTH_MM, paperSpec, type PaperSpec } from '../paper'
import { patternShapes } from '../pattern'
import {
  CREW_FACE_RING_MM, FILM, LABEL, LINE_HEIGHT, LINE_PITCH_MM, LINE_WIDTH_MM, PHOTO_MISSING_BG, PHOTO_MISSING_INK,
  POLAROID_CARD, POLAROID_INSET, STAMP, TAPE_OPACITY, TAPE_TORN, filmHoles, pictureWindowBox, pictureWindowHasRoom,
  roundedRadius, stampFontMm,
} from '../style'
import { captionLook, STYLES } from '../styles'
import { qrMatrix, qrRuns } from '../qr'
import { QR_INK, cleanQrCaption, qrLayout } from '../qrCode'
import { OUTLINE_EM, SLANT, boldKind, hasLook, justifies } from '../textLook'
import { bleedBox, mmToPt, pxForMm } from '../units'
import { multiply, normalizeColor, parseSvg, type Matrix, type SvgDrawing } from './svg'
import { DeviceFailed, askDevice, deviceWidth, makeLetters, withLook, type DeviceLetters, type LetterCache, type LetterLook } from './letters'
import { LONG_TEXT, putLetters } from './stored'
import { isRightToLeft, layoutText, lettersMissing, needsDevice, shapeToPath, type DevicePart, type TextFonts, type TextLayout } from './text'

export type StickerSource = { kind: 'svg'; text: string } | { kind: 'png'; bytes: Uint8Array }
export interface TraceEvent { page: number; type: 'text' | 'sticker' | 'doodle' | 'qr'; text?: string; url?: string; caption?: string; id?: string; vector?: true; strokes?: number }

export interface ExportDeps {
  /**
   * JPEG of the part of the photo shown in the window (`crop` cover-fit), at most `targetPx`, with `filter`'s colour
   * matrix applied to its pixels when given (omitted for an unfiltered photo), after the brighten curve when `brighten`
   * (omitted when off); null if missing/undecodable.
   */
  loadImage(photoId: string, crop: Box, targetPx: { w: number; h: number }, quality: number, filter?: FilterId, brighten?: boolean): Promise<Uint8Array | null>
  /** 'tw:…' bundled SVG or 'user:…' upload (PNG or SVG). */
  loadSticker(id: string): Promise<StickerSource | null>
  /** Rasterises an SVG the vector reader cannot handle (PNG bytes); optional. */
  rasterizeSvg?(svg: string, targetPx: { w: number; h: number }): Promise<Uint8Array | null>
  /** JPEG of a bundled paper texture; optional. Absent, rejected or null: the page keeps its base colour. */
  loadPaper?(name: 'watercolour' | 'map'): Promise<Uint8Array | null>
  /** SVG text of a bundled cover illustration; optional. Absent, rejected, null or unreadable: the layer is left out. */
  loadIllustration?(id: IllustrationId): Promise<string | null>
  fonts: Record<FontId, ArrayBuffer>
  /** Kalam's bold file, for bold texts; optional. Absent: bold Kalam is outlined, and what it lends other fonts stays plain. */
  kalamBold?: ArrayBuffer
  /** The device's own fonts, for letters the app's lack; optional. Absent or not ready: those letters are boxes. */
  letters?: DeviceLetters
  /** A text with letters that can't be printed (the whole text of an element or a label). */
  onMissingLetters?(text: string): void
  onMissing?(photoId: string): void
  /** A sticker that could not be loaded or drawn (left out of the page). */
  onMissingSticker?(stickerId: string): void
  /** A paper or illustration of the app that could not be loaded or drawn, by its name for people (left out of the page). */
  onMissingArt?(name: string): void
  /** Frees what the deps hold (the export worker); called when the export run ends. */
  dispose?(): void
  /** Debug hook: what was drawn on which page (0-based). */
  trace?(e: TraceEvent): void
}

/**
 * Shared across the copies of one export run, so each photo is decoded and encoded once. The JPEGs
 * are kept as Blobs, which the browser may hold on disk rather than in the page's memory.
 */
export interface AssetCache {
  images: Map<string, Promise<Blob | null>>
  stickers: Map<string, Promise<StickerSource | null>>
  illustrations: Map<IllustrationId, Promise<SvgDrawing | null>>
  letters: LetterCache
}
export const EXPORT_DPI = { print: 300, screen: 150 } as const
export const JPEG_QUALITY = { print: 0.92, screen: 0.8 } as const

export const newAssetCache = (): AssetCache => ({ images: new Map(), stickers: new Map(), illustrations: new Map(), letters: new Map() })

export interface DrawContext {
  doc: PDFDocument
  page: PDFPage
  pageIndex: number
  book: Book
  deps: ExportDeps
  dpi: number
  quality: number
  cache: AssetCache
  /** Per-document embedded images, so a window used twice is embedded once. */
  embedded: Map<string, Promise<PDFImage | null>>
}

export function color(c: string): Color {
  const hex = normalizeColor(c) ?? '#000000'
  return rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255)
}

// ---- Page ----------------------------------------------------------------------------------------

/**
 * Background over the whole bleed box, from the shared paper description: the base colour, a texture or trip
 * photo, the pattern (lines, dots, grid, weave, or a cover's), then a cover illustration — all below the elements.
 */
export async function drawBackground(ctx: DrawContext, page: Page): Promise<void> {
  const { page: pdf, book } = ctx
  const spec = paperSpec(page, book)
  const { width, height } = pdf.getSize()
  pdf.drawRectangle({ x: 0, y: 0, width, height, color: color(spec.base) })
  if (spec.texture) await drawTexture(ctx, spec.texture, width, height)
  if (spec.photo) await drawPhotoPaper(ctx, spec.photo, spec.band, width, height)
  if (spec.pattern) drawPattern(ctx, spec.pattern, spec.ink, width, height)
  if (spec.cover) drawCoverPattern(ctx, spec.cover, spec.ink, width, height)
  if (spec.illustration) await drawIllustration(ctx, spec.illustration, height)
}

/** Lines, dots, grid or weave as opaque rectangles or circles in the pre-blended ink. */
function drawPattern(ctx: DrawContext, pattern: NonNullable<PaperSpec['pattern']>, inkHex: string, width: number, height: number) {
  const { page: pdf, book } = ctx
  const ink = color(inkHex)
  const bleed = book.bleed
  // Trim coordinates (mm, y down) → PDF pt.
  const px = (x: number) => mmToPt(bleed + x)
  const py = (y: number) => height - mmToPt(bleed + y)
  const hLine = (bottomMm: number, lw: number) => pdf.drawRectangle({ x: 0, y: py(bottomMm), width, height: mmToPt(lw), color: ink })
  const vLine = (rightMm: number, lw: number) => pdf.drawRectangle({ x: px(rightMm - lw), y: 0, width: mmToPt(lw), height, color: ink })
  if (pattern === 'lines' || pattern === 'grid') {
    // The line's bottom (right) edge sits on k × pitch.
    for (let k = 1; k * LINE_PITCH_MM - LINE_WIDTH_MM < book.trim.h + bleed; k++) hLine(k * LINE_PITCH_MM, LINE_WIDTH_MM)
    if (pattern === 'grid') for (let k = 1; k * LINE_PITCH_MM - LINE_WIDTH_MM < book.trim.w + bleed; k++) vLine(k * LINE_PITCH_MM, LINE_WIDTH_MM)
  } else if (pattern === 'dots') {
    const r = mmToPt(DOT_DIAMETER_MM / 2)
    for (let j = -Math.floor(bleed / LINE_PITCH_MM); j * LINE_PITCH_MM <= book.trim.h + bleed; j++)
      for (let i = -Math.floor(bleed / LINE_PITCH_MM); i * LINE_PITCH_MM <= book.trim.w + bleed; i++)
        pdf.drawCircle({ x: px(i * LINE_PITCH_MM), y: py(j * LINE_PITCH_MM), size: r, color: ink })
  } else {
    for (let k = 1; k * WEAVE_PITCH_MM - WEAVE_WIDTH_MM < book.trim.h + bleed; k++) hLine(k * WEAVE_PITCH_MM, WEAVE_WIDTH_MM)
    for (let k = 1; k * WEAVE_PITCH_MM - WEAVE_WIDTH_MM < book.trim.w + bleed; k++) vLine(k * WEAVE_PITCH_MM, WEAVE_WIDTH_MM)
  }
}

/** Control points of a quarter circle as a Bezier curve, as a share of the radius. */
const QUARTER = 0.5523

/** A cover pattern's shapes in the pre-blended ink, one path per line. The numbers written are trim mm, y down. */
function drawCoverPattern(ctx: DrawContext, id: PatternId, inkHex: string, width: number, height: number) {
  const { page: pdf, book } = ctx
  const ink = color(inkHex), s = mmToPt(1), bleed = mmToPt(book.bleed)
  pdf.pushOperators(
    pushGraphicsState(), rectangle(0, 0, width, height), clip(), endPath(),
    concatTransformationMatrix(s, 0, 0, -s, bleed, height - bleed), setFillingColor(ink), setStrokingColor(ink), setLineJoin(LineJoinStyle.Round),
  )
  for (const shape of patternShapes(id, book.trim, book.bleed)) {
    if (shape.kind === 'rect') pdf.pushOperators(rectangle(shape.box.x, shape.box.y, shape.box.w, shape.box.h), fill())
    else if (shape.kind === 'dot') {
      const { x, y, r } = shape, c = r * QUARTER
      pdf.pushOperators(
        moveTo(x + r, y), appendBezierCurve(x + r, y + c, x + c, y + r, x, y + r), appendBezierCurve(x - c, y + r, x - r, y + c, x - r, y),
        appendBezierCurve(x - r, y - c, x - c, y - r, x, y - r), appendBezierCurve(x + c, y - r, x + r, y - c, x + r, y), fill(),
      )
    } else {
      const { pts } = shape
      const ops = [setLineWidth(shape.width), moveTo(pts[0], pts[1])]
      for (let i = 2; i < pts.length; i += 2) ops.push(lineTo(pts[i], pts[i + 1]))
      pdf.pushOperators(...ops, stroke())
    }
  }
  pdf.pushOperators(popGraphicsState())
}

const PAPER_NAMES = { watercolour: 'Watercolour paper', map: 'Old map paper' } as const

/** The paper texture, embedded once per document, cover-fitted over the page and clipped to it. */
async function drawTexture(ctx: DrawContext, name: 'watercolour' | 'map', width: number, height: number) {
  const key = `paper:${name}`
  let img = ctx.embedded.get(key)
  if (!img) {
    img = Promise.resolve()
      .then(() => ctx.deps.loadPaper?.(name))
      .then((b) => (b ? ctx.doc.embedJpg(b) : null))
      .catch(() => null)
    ctx.embedded.set(key, img)
  }
  const image = await img
  if (!image) { ctx.deps.onMissingArt?.(PAPER_NAMES[name]); return }
  const s = Math.max(width / image.width, height / image.height)
  const w = image.width * s, h = image.height * s
  ctx.page.pushOperators(pushGraphicsState(), rectangle(0, 0, width, height), clip(), endPath())
  ctx.page.drawImage(image, { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h })
  ctx.page.pushOperators(popGraphicsState())
}

/**
 * A trip photo as the page's paper: the whole photo cover-fitted over the bleed box, a white wash of opacity `fade`,
 * and on a cover the dark band behind its words. A photo that is missing leaves just the base tint, reported once.
 */
async function drawPhotoPaper(ctx: DrawContext, photo: { photoId: string; fade: number }, band: PaperSpec['band'], width: number, height: number) {
  const { book, page } = ctx
  const known = book.photos.some((p) => p.id === photo.photoId)
  const bleedMm = bleedBox(book)
  const img = known ? await embedImage(ctx, photo.photoId, { x: 0, y: 0, w: 1, h: 1 }, { w: bleedMm.w, h: bleedMm.h }) : null
  if (!img) { ctx.deps.onMissing?.(photo.photoId); return }
  page.drawImage(img, { x: 0, y: 0, width, height })
  if (photo.fade > 0) page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1), opacity: photo.fade })
  if (band) {
    const h = mmToPt(band.h)
    page.drawRectangle({ x: 0, y: height - mmToPt(book.bleed + band.y) - h, width, height: h, color: rgb(0, 0, 0), opacity: band.opacity })
  }
}

/** A cover illustration as vector shapes in illustrationBox (bleed-box wide, on the bleed bottom, at most 2/3 trim tall). */
async function drawIllustration(ctx: DrawContext, id: IllustrationId, height: number) {
  let src = ctx.cache.illustrations.get(id)
  if (!src) {
    src = Promise.resolve()
      .then(() => ctx.deps.loadIllustration?.(id))
      .then((t) => (t ? parseSvg(t) : null))
      .catch(() => null)
    ctx.cache.illustrations.set(id, src)
  }
  const svg = await src
  if (!svg) { ctx.deps.onMissingArt?.(`${ILLUSTRATION_LABEL[id]} illustration`); return }
  const { book } = ctx
  const [minX, minY, vw, vh] = svg.viewBox
  const box = illustrationBox(book.trim, book.bleed, vw / vh)
  const s = mmToPt(box.w) / vw
  // SVG user space (y down) → page pt (y up): (minX, minY) goes to the box's top-left corner.
  drawShapes(ctx.page, svg, [s, 0, 0, -s, mmToPt(book.bleed + box.x) - minX * s, height - mmToPt(book.bleed + box.y) + minY * s])
}

/** Runs `draw` in the element's frame (see the file comment). */
function inFrame(ctx: DrawContext, box: Box, rotation: number, draw: (w: number, h: number) => Promise<void> | void) {
  const { book, page } = ctx
  const H = page.getHeight()
  const w = mmToPt(box.w), h = mmToPt(box.h)
  const cx = mmToPt(book.bleed + box.x + box.w / 2)
  const cy = H - mmToPt(book.bleed + box.y + box.h / 2)
  const r = (-rotation * Math.PI) / 180 // clockwise on screen (y down) is negative in PDF (y up)
  const c = Math.cos(r), s = Math.sin(r)
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(1, 0, 0, 1, cx, cy),
    concatTransformationMatrix(c, s, -s, c, 0, 0),
    concatTransformationMatrix(1, 0, 0, 1, -w / 2, -h / 2),
  )
  const done = () => page.pushOperators(popGraphicsState())
  const out = draw(w, h)
  return out instanceof Promise ? out.then(done, (e) => { done(); throw e }) : Promise.resolve(done())
}

export async function drawElement(ctx: DrawContext, el: Element) {
  switch (el.type) {
    case 'photo': return inFrame(ctx, el.box, el.rotation, (w, h) => drawPhoto(ctx, el, w, h))
    case 'text': return inFrame(ctx, el.box, el.rotation, (w, h) => drawTextEl(ctx, el, w, h))
    case 'sticker': return inFrame(ctx, el.box, el.rotation, (w, h) => drawSticker(ctx, el, w, h))
    case 'tape': return inFrame(ctx, el.box, el.rotation, (w, h) => drawTape(ctx, el, w, h))
    case 'stamp': return inFrame(ctx, el.box, el.rotation, (w, h) => drawStamp(ctx, el, w, h))
    case 'piece': return inFrame(ctx, el.box, el.rotation, (w, h) => drawPiece(ctx, el, w, h))
    case 'qr': return inFrame(ctx, el.box, el.rotation, (w, h) => drawQr(ctx, el, w, h))
    case 'doodle': return inFrame(ctx, el.box, el.rotation, (_w, h) => drawDoodle(ctx, el, h))
  }
}

// ---- Doodles -------------------------------------------------------------------------------------

/** Each stroke's path in box mm, stroked only (no `color`, so nothing is filled), round caps; the frame's origin is the bottom-left. */
function drawDoodle(ctx: DrawContext, el: DoodleEl, h: number) {
  // drawSvgPath has no join option; the frame's Q ends this.
  ctx.page.pushOperators(setLineJoin(LineJoinStyle.Round))
  for (const s of el.strokes) {
    ctx.page.drawSvgPath(strokePath(s.pts, el.box.w, el.box.h), {
      x: 0, y: h, scale: mmToPt(1), borderColor: color(s.color), borderWidth: strokeWidthMm(el, s), // mm: the mm → pt scale matrix applies to the line width too
      borderLineCap: LineCapStyle.Round,
    })
  }
  ctx.deps.trace?.({ page: ctx.pageIndex, type: 'doodle', strokes: el.strokes.length })
}

// ---- Text ----------------------------------------------------------------------------------------

type Drawn = void | Promise<void>
interface Ink { font: FontId; sizePt: number; color: string; opacity?: number; look?: LetterLook }

/**
 * Runs `use` with the fonts for `text`: at once where the app's own draw it all, else when the device's are ready. `use`
 * draws nothing before all the device's letters are made, so when the device fails it is run again without them. Texts
 * with letters that can't be printed are reported. `look`: a bold or italic text's.
 */
function withFonts(ctx: DrawContext, font: FontId, text: string, use: (fonts: TextFonts) => Drawn, look?: LetterLook): Drawn {
  const { fonts: files, kalamBold, letters, onMissingLetters } = ctx.deps
  const kalam = look?.weight && kalamBold ? kalamBold : files.kalam
  const fonts: TextFonts = { primary: font === 'kalam' ? kalam : files[font], fallback: kalam, ...(look?.weight ? { weight: 700 } : {}), ...(look?.italic ? { slant: SLANT } : {}) }
  if (!needsDevice(text, fonts)) return use(fonts)
  const missing = lettersMissing(text, fonts).join('')
  return (async () => {
    if (letters) try {
      if (await askDevice(() => letters.ready(text, font, ...withLook(look))).catch(() => false)) {
        const lost = missing !== '' && askDevice(() => letters.lacks(missing, font, ...withLook(look)))
        await use({ ...fonts, device: { width: (t) => deviceWidth(letters, t, font, look) } })
        if (lost) onMissingLetters?.(text)
        return
      }
    } catch (e) {
      if (!(e instanceof DeviceFailed)) throw e
    }
    // Without the device, letters are boxes, and the words of a line with right-to-left ones may be out of order.
    if (missing || isRightToLeft(text)) onMissingLetters?.(text)
    return use(fonts)
  })()
}

/**
 * Draws laid-out lines with their block's top at `top` (pt from the frame bottom, y up) and left at `left`, after
 * `first` (what is under them).
 */
function drawLines(ctx: DrawContext, layout: TextLayout, left: number, top: number, ink: Ink, first?: () => void): Drawn {
  const y = (i: number) => top - i * layout.lineHeight - layout.baseline
  const words = () => {
    first?.()
    // An outline in the letters' own colour, half of it outside them. drawSvgPath has no join option; the frame's Q ends this.
    const line = ink.look?.outline && { borderColor: color(ink.color), borderWidth: ink.look.outline * ink.sizePt }
    if (line) ctx.page.pushOperators(setLineJoin(LineJoinStyle.Round))
    layout.lines.forEach((l, i) => {
      if (l.d) ctx.page.drawSvgPath(l.d, { x: left + l.x, y: y(i), color: color(ink.color), opacity: ink.opacity ?? 1, ...line })
      if (l.letters) putLetters(ctx.doc, ctx.page, l.letters, left + l.x, y(i), ink.sizePt, color(ink.color), ink.look)
    })
  }
  return withLetters(ctx, layout.lines.map((l, i) => ({ pics: l.pics, x: left + l.x, y: y(i) })), ink, words)
}

/** Runs `words`, then puts the device's letters of the lines at their pens; those are all made first. */
function withLetters(ctx: DrawContext, lines: { pics?: DevicePart[]; x: number; y: number }[], { font, sizePt, color: ink, opacity = 1, look }: Ink, words: () => void): Drawn {
  const pics = lines.flatMap(({ pics, x, y }) => (pics ?? []).map((p) => ({ text: p.text, x: x + p.x, y })))
  if (!pics.length) return words()
  return (async () => {
    const put: (() => void)[] = []
    for (const p of pics) put.push(await makeLetters(ctx.doc, ctx.page, ctx.cache.letters, ctx.deps.letters!, { ...p, font, sizePt, color: normalizeColor(ink) ?? '#000000', opacity, look }))
    words()
    for (const p of put) p()
  })()
}

/** How a text's letters are made bold and italic; nothing for a plain one. */
function lookOf(ctx: DrawContext, el: Extract<Element, { type: 'text' }>): LetterLook | undefined {
  let bold = boldKind(el.font, el.bold)
  if (el.font === 'kalam' && bold === 'weight' && !ctx.deps.kalamBold) bold = 'outline'
  if (bold === 'none' && !el.italic) return undefined
  return { ...(bold === 'weight' ? { weight: 700 } : bold === 'outline' ? { outline: OUTLINE_EM } : {}), ...(el.italic ? { italic: true } : {}) }
}

function drawTextEl(ctx: DrawContext, el: Extract<Element, { type: 'text' }>, w: number, h: number): Drawn {
  ctx.deps.trace?.({ page: ctx.pageIndex, type: 'text', text: el.text })
  if (el.label || el.role === 'copy-name') return withFonts(ctx, el.font, el.text, (fonts) => drawAddedLine(ctx, el, fonts, w, h))
  const look = lookOf(ctx, el)
  return withFonts(ctx, el.font, el.text, (fonts) => {
    const layout = layoutText(el.text, el.text.length > LONG_TEXT ? { ...fonts, apart: true } : fonts, el.sizePt, w, justifies(el) ? 'justify' : el.align, LINE_HEIGHT, hasLook(el) ? 'screen' : true)
    // Vertically centred in the box, overflowing equally both ways, like the editor's flex column.
    const blockH = layout.lines.length * layout.lineHeight
    return drawLines(ctx, layout, 0, h - (h - blockH) / 2, { font: el.font, sizePt: el.sizePt, color: el.color, look })
  }, look)
}

/** A line the export adds to a cover: always one line, smaller when its real width needs it, and on its paper label when it has one. */
function drawAddedLine(ctx: DrawContext, el: Extract<Element, { type: 'text' }>, fonts: TextFonts, w: number, h: number): Drawn {
  const margin = el.label ? 2 * LABEL.padX : 0
  const at = (sizePt: number) => layoutText(el.text, fonts, sizePt, w, 'center', LINE_HEIGHT, false)
  let sizePt = el.sizePt, layout = at(sizePt)
  const wide = layout.lines[0].width + margin * sizePt
  if (wide > w + 1e-6) { sizePt *= w / wide; layout = at(sizePt) }
  const label = () => {
    const lw = layout.lines[0].width + margin * sizePt, lh = layout.lineHeight + 2 * LABEL.padY * sizePt
    ctx.page.pushOperators(pushGraphicsState(), setFillingColor(color(LABEL.paper)), ...roundedRect((w - lw) / 2, (h - lh) / 2, lw, lh, mmToPt(LABEL.radius)), fill(), popGraphicsState())
  }
  return drawLines(ctx, layout, 0, h - (h - layout.lineHeight) / 2, { font: el.font, sizePt, color: el.color }, el.label ? label : undefined)
}

/**
 * `text` + `keep` as it fits on one line `w` wide: when too wide, `text` (less any "…" it already ends with) is
 * shortened by measured width and "…" goes between it and `keep`.
 */
function fitLine(fonts: TextFonts, text: string, keep: string, sizePt: number, w: number): string {
  const width = (t: string) => shapeToPath(t, fonts.primary, sizePt, fonts.fallback, fonts.device).width
  if (width(text + keep) <= w) return text + keep
  const rest = text.replace(/…$/u, ''), chars = fonts.device ? graphemes(rest) : Array.from(rest)
  while (chars.length && width(chars.join('') + '…' + keep) > w) chars.pop()
  return chars.join('') + '…' + keep
}

/** One line, shortened with an ellipsis to fit `w`, centred in a `w` × `h` strip whose bottom-left is (x, y). */
function drawCentredLine(ctx: DrawContext, text: string, font: FontId, sizePt: number, x: number, y: number, w: number, h: number, ink: string, lineHeight: number): Drawn {
  ctx.deps.trace?.({ page: ctx.pageIndex, type: 'text', text })
  return withFonts(ctx, font, text, (fonts) => {
    const layout = layoutText(fitLine(fonts, text, '', sizePt, w), fonts, sizePt, w, 'center', lineHeight, false)
    return drawLines(ctx, layout, x, y + h - (h - layout.lineHeight) / 2, { font, sizePt, color: ink })
  })
}

/**
 * One centred line in `box`, turned by `rotation` like an element and never wrapped: `text` is shortened with "…"
 * by measured width, keeping `keep` after it (the spine's " · 2"). Traces the line as drawn.
 */
export function drawOneLine(ctx: DrawContext, box: Box, rotation: number, text: string, keep: string, font: FontId, sizePt: number, ink: string) {
  return inFrame(ctx, box, rotation, (w, h) => withFonts(ctx, font, text + keep, (fonts) => {
    const line = fitLine(fonts, text, keep, sizePt, w)
    const layout = layoutText(line, fonts, sizePt, w, 'center', LINE_HEIGHT, false)
    return drawLines(ctx, layout, 0, h - (h - layout.lineHeight) / 2, { font, sizePt, color: ink },
      () => ctx.deps.trace?.({ page: ctx.pageIndex, type: 'text', text: line }))
  }))
}

/** A page's number, on one line at the outside of its box. */
export function drawPageMark(ctx: DrawContext, mark: PageMark) {
  const { text, box, align, font, sizePt, color: ink } = mark
  return inFrame(ctx, box, 0, (w, h) => {
    ctx.deps.trace?.({ page: ctx.pageIndex, type: 'text', text })
    return withFonts(ctx, font, text, (fonts) => {
      const layout = layoutText(text, fonts, sizePt, w, align, LINE_HEIGHT, false)
      return drawLines(ctx, layout, 0, h - (h - layout.lineHeight) / 2, { font, sizePt, color: ink })
    })
  })
}

// ---- Photos --------------------------------------------------------------------------------------

function embedImage(ctx: DrawContext, photoId: string, crop: Box, winMm: { w: number; h: number }, filter?: FilterId, brighten?: boolean): Promise<PDFImage | null> {
  const px = { w: Math.max(1, Math.round(pxForMm(winMm.w, ctx.dpi))), h: Math.max(1, Math.round(pxForMm(winMm.h, ctx.dpi))) }
  // The filter and brighten are part of the key (the same photo can print in two treatments); a plain key is unchanged.
  const key = `${photoId}|${crop.x},${crop.y},${crop.w},${crop.h}|${px.w}x${px.h}|${ctx.quality}${filter ? `|${filter}` : ''}${brighten ? '|brighten' : ''}`
  let blob = ctx.cache.images.get(key)
  if (!blob) {
    // Extra arguments only when set, so a plain photo's call is the same as before.
    const load = brighten ? ctx.deps.loadImage(photoId, crop, px, ctx.quality, filter, true)
      : filter ? ctx.deps.loadImage(photoId, crop, px, ctx.quality, filter) : ctx.deps.loadImage(photoId, crop, px, ctx.quality)
    blob = load.then((b) => (b ? new Blob([b as BlobPart]) : null), () => null)
    ctx.cache.images.set(key, blob)
  }
  let img = ctx.embedded.get(key)
  if (!img) {
    img = blob.then(async (bl) => {
      if (!bl) return null
      const b = new Uint8Array(await bl.arrayBuffer())
      return b[0] === 0x89 ? ctx.doc.embedPng(b) : ctx.doc.embedJpg(b)
    }).catch(() => null)
    ctx.embedded.set(key, img)
  }
  return img
}

/** Grey "Photo missing" box filling a w × h window at (x, y). */
function drawMissing(ctx: DrawContext, x: number, y: number, w: number, h: number): Drawn {
  ctx.page.drawRectangle({ x, y, width: w, height: h, color: color(PHOTO_MISSING_BG) })
  const sizePt = Math.max(7, Math.min(14, w / 10))
  return drawCentredLine(ctx, photoMissing(langOf(ctx.book)), 'kalam', sizePt, x + 2, y, Math.max(1, w - 4), h, PHOTO_MISSING_INK, 1.15)
}

/** Quarter-circle Bézier control distance, as a fraction of the radius. */
const KAPPA = 0.5522847498

function ellipse(cx: number, cy: number, rx: number, ry: number) {
  const k = KAPPA
  return [
    moveTo(cx + rx, cy),
    appendBezierCurve(cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry),
    appendBezierCurve(cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy),
    appendBezierCurve(cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry),
    appendBezierCurve(cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy),
    closePath(),
  ]
}

/** Rounded rectangle (bottom-left at x, y; corner radius r): 4 lines and 4 quarter Béziers. */
function roundedRect(x: number, y: number, w: number, h: number, r: number): PDFOperator[] {
  r = Math.max(0, Math.min(r, w / 2, h / 2))
  const k = r * (1 - KAPPA), x1 = x + w, y1 = y + h
  return [
    moveTo(x + r, y),
    lineTo(x1 - r, y),
    appendBezierCurve(x1 - k, y, x1, y + k, x1, y + r),
    lineTo(x1, y1 - r),
    appendBezierCurve(x1, y1 - k, x1 - k, y1, x1 - r, y1),
    lineTo(x + r, y1),
    appendBezierCurve(x + k, y1, x, y1 - k, x, y1 - r),
    lineTo(x, y + r),
    appendBezierCurve(x, y + k, x + k, y, x + r, y),
    closePath(),
  ]
}

/** A mm box (top-left origin, y down, relative to the element box) in the element frame (pt, bottom-left origin, y up). */
function frameRect(b: Box, h: number) {
  return { x: mmToPt(b.x), y: h - mmToPt(b.y + b.h), w: mmToPt(b.w), h: mmToPt(b.h) }
}

async function drawPhoto(ctx: DrawContext, el: Extract<Element, { type: 'photo' }>, w: number, h: number) {
  const { page } = ctx
  const fail = () => ctx.deps.onMissing?.(el.photoId)
  if (el.role === 'crew-face') {
    const ring = mmToPt(CREW_FACE_RING_MM)
    page.drawEllipse({ x: w / 2, y: h / 2, xScale: w / 2, yScale: h / 2, color: rgb(1, 1, 1) })
    const img = await embedImage(ctx, el.photoId, el.crop, { w: el.box.w - 2 * CREW_FACE_RING_MM, h: el.box.h - 2 * CREW_FACE_RING_MM })
    page.pushOperators(pushGraphicsState(), ...ellipse(w / 2, h / 2, w / 2 - ring, h / 2 - ring), clip(), endPath())
    if (img) page.drawImage(img, { x: ring, y: ring, width: w - 2 * ring, height: h - 2 * ring })
    else { fail(); await drawMissing(ctx, ring, ring, w - 2 * ring, h - 2 * ring) }
    page.pushOperators(popGraphicsState())
    return
  }
  const winMm = pictureWindowBox(el)
  const win = frameRect(winMm, h)
  let clipPath: PDFOperator[] | null = null
  switch (el.frame) {
    case 'polaroid': {
      const I = POLAROID_INSET
      // The same window, measured from the card edges as the PDF always has, so old books print byte-identically
      // (frameRect differs in the last bits). Only used when the window has room (see below), so no clamping applies.
      win.x = mmToPt(I.side); win.w = w - mmToPt(2 * I.side)
      win.y = mmToPt(I.bottom); win.h = h - mmToPt(I.top + I.bottom)
      page.drawRectangle({ x: 0, y: 0, width: w, height: h, color: color(POLAROID_CARD) })
      if (el.caption) {
        // The caption follows the book's style; Diary's is Caveat in INK_BLUE at POLAROID_CAPTION_MM, as before.
        const cap = captionLook(ctx.book.theme)
        const sizePt = mmToPt(cap.sizeMm)
        await drawCentredLine(ctx, el.caption, cap.font, sizePt, mmToPt(I.side), 0, w - mmToPt(2 * I.side), mmToPt(I.bottom), cap.color, 1)
      }
      break
    }
    case 'border':
      page.drawRectangle({ x: 0, y: 0, width: w, height: h, color: color(POLAROID_CARD) })
      break
    case 'film': {
      page.drawRectangle({ x: 0, y: 0, width: w, height: h, color: color(FILM.color) })
      const holes = filmHoles(el.box.w, el.box.h).flatMap((b) => {
        const r = frameRect(b, h)
        return [...roundedRect(r.x, r.y, r.w, r.h, mmToPt(FILM.holeRadius * b.w)), fill()]
      })
      if (holes.length) page.pushOperators(pushGraphicsState(), setFillingColor(color(FILM.hole)), ...holes, popGraphicsState())
      break
    }
    case 'rounded':
      clipPath = roundedRect(0, 0, w, h, mmToPt(roundedRadius(el.box.w, el.box.h)))
      break
    case 'round':
      clipPath = ellipse(w / 2, h / 2, w / 2, h / 2)
      break
  }
  // A window with no room draws no picture, no placeholder and reports nothing missing, as before frames existed.
  if (!pictureWindowHasRoom(el)) return
  // Rounded and round clip the picture (or the placeholder) in the element's own, rotated frame, like the crew face.
  if (clipPath) page.pushOperators(pushGraphicsState(), ...clipPath, clip(), endPath())
  const img = await embedImage(ctx, el.photoId, el.crop, winMm, el.filter, el.brighten)
  if (img) page.drawImage(img, { x: win.x, y: win.y, width: win.w, height: win.h })
  else { fail(); await drawMissing(ctx, win.x, win.y, win.w, win.h) }
  if (clipPath) page.pushOperators(popGraphicsState())
}

// ---- Stickers ------------------------------------------------------------------------------------

function drawSticker(ctx: DrawContext, el: Extract<Element, { type: 'sticker' }>, w: number, h: number) {
  return drawStickerId(ctx, el.stickerId, el.box, w, h)
}

/**
 * Sticker `id` contained in a w × h pt box whose bottom-left is the current origin (`mm` is the same box in mm, for
 * the rasterising size). Loaded once per export run through the shared cache; traced, or reported missing.
 */
async function drawStickerId(ctx: DrawContext, id: string, mm: { w: number; h: number }, w: number, h: number) {
  let src = ctx.cache.stickers.get(id)
  if (!src) { src = ctx.deps.loadSticker(id).catch(() => null); ctx.cache.stickers.set(id, src) }
  const s = await src
  const missing = () => ctx.deps.onMissingSticker?.(id)
  if (!s) { missing(); return }
  const px = { w: Math.max(1, Math.round(pxForMm(mm.w, ctx.dpi))), h: Math.max(1, Math.round(pxForMm(mm.h, ctx.dpi))) }
  if (s.kind === 'svg') {
    const svg = parseSvg(s.text)
    if (svg) {
      drawSvg(ctx.page, svg, w, h)
      ctx.deps.trace?.({ page: ctx.pageIndex, type: 'sticker', id, vector: true })
      return
    }
    const png = await ctx.deps.rasterizeSvg?.(s.text, px).catch(() => null)
    if (!png || !(await drawContained(ctx, png, w, h))) { missing(); return }
  } else if (!(await drawContained(ctx, s.bytes, w, h))) { missing(); return }
  ctx.deps.trace?.({ page: ctx.pageIndex, type: 'sticker', id })
}

/** Image scaled to fit inside w × h, centred (CSS object-fit: contain). False if the bytes are not a usable image. */
async function drawContained(ctx: DrawContext, bytes: Uint8Array, w: number, h: number): Promise<boolean> {
  const img = await (bytes[0] === 0x89 ? ctx.doc.embedPng(bytes) : ctx.doc.embedJpg(bytes)).catch(() => null)
  if (!img) return false
  const s = Math.min(w / img.width, h / img.height)
  ctx.page.drawImage(img, { x: (w - img.width * s) / 2, y: (h - img.height * s) / 2, width: img.width * s, height: img.height * s })
  return true
}

function drawSvg(page: PDFPage, svg: SvgDrawing, w: number, h: number) {
  const [minX, minY, vw, vh] = svg.viewBox
  const s = Math.min(w / vw, h / vh)
  // SVG user space (y down) → frame: scale, flip, and centre the contained drawing.
  drawShapes(page, svg, [s, 0, 0, -s, (w - vw * s) / 2 - minX * s, h - (h - vh * s) / 2 + minY * s])
}

/** Fills each parsed shape with `base` (SVG user space → current PDF space) applied. */
function drawShapes(page: PDFPage, svg: SvgDrawing, base: Matrix) {
  for (const shape of svg.shapes) {
    const m = shape.matrix ? multiply(base, shape.matrix) : base
    // drawSvgPath applies its own scale(1, -1); the extra flip here cancels it.
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m), concatTransformationMatrix(1, 0, 0, -1, 0, 0))
    page.drawSvgPath(shape.d, { x: 0, y: 0, color: color(shape.fill) })
    page.pushOperators(popGraphicsState())
  }
}

// ---- Tape and stamps -----------------------------------------------------------------------------

function drawTape(ctx: DrawContext, el: Extract<Element, { type: 'tape' }>, w: number, h: number) {
  const d = TAPE_TORN.map(([x, y], i) => `${i ? 'L' : 'M'}${x * w} ${y * h}`).join('') + 'Z'
  ctx.page.drawSvgPath(d, { x: 0, y: h, color: color(el.color), opacity: TAPE_OPACITY })
}

function drawStamp(ctx: DrawContext, el: Extract<Element, { type: 'stamp' }>, w: number, h: number): Drawn {
  const b = mmToPt(STAMP.border), r = Math.max(0, mmToPt(STAMP.radius) - b / 2)
  const x0 = b / 2, y0 = b / 2, x1 = w - b / 2, y1 = h - b / 2
  // Rounded rectangle along the middle of the CSS border (y down from the frame's top-left).
  const d = `M${x0 + r} ${y0}H${x1 - r}Q${x1} ${y0} ${x1} ${y0 + r}V${y1 - r}Q${x1} ${y1} ${x1 - r} ${y1}H${x0 + r}Q${x0} ${y1} ${x0} ${y1 - r}V${y0 + r}Q${x0} ${y0} ${x0 + r} ${y0}Z`
  const ink = color(el.color)
  ctx.page.drawSvgPath(d, { x: 0, y: h, borderColor: ink, borderWidth: b, borderOpacity: STAMP.opacity, borderDashArray: [3 * b, 3 * b] })
  const sizePt = mmToPt(stampFontMm(el))
  for (const l of el.lines) ctx.deps.trace?.({ page: ctx.pageIndex, type: 'text', text: l })
  const text = el.lines.join('\n')
  return withFonts(ctx, 'special-elite', text, (fonts) => {
    const layout = layoutText(text, fonts, sizePt, w - 2 * b, 'center', undefined, false)
    const blockH = layout.lines.length * layout.lineHeight
    return drawLines(ctx, layout, b, h - (h - blockH) / 2, { font: 'special-elite', sizePt, color: el.color, opacity: STAMP.opacity })
  })
}

// ---- QR codes ------------------------------------------------------------------------------------

const QR_CARD_RADIUS_MM = 1.5
const QR_CAPTION_PT = 9

/** A white rounded card, the dark modules as one filled path (a rectangle per run) and the caption on the strip, from qrLayout. */
function drawQr(ctx: DrawContext, el: QrEl, w: number, h: number): Drawn {
  const { page } = ctx
  const { module, origin, caption } = qrLayout(el)
  page.drawSvgPath(rectPath({ x: 0, y: 0, w: el.box.w, h: el.box.h }, QR_CARD_RADIUS_MM), { x: 0, y: h, scale: mmToPt(1), color: rgb(1, 1, 1) })
  const m = qrMatrix(el.url)
  const ink = color(QR_INK)
  if (m) {
    // One path of every run, in module units from the code's top-left: filled at once, so no hairline seams
    // appear where runs meet as they do between separately filled rectangles.
    const d = qrRuns(m).map((r) => `M${r.x} ${r.y}h${r.w}v1h${-r.w}Z`).join('')
    page.drawSvgPath(d, { x: mmToPt(origin.x), y: h - mmToPt(origin.y), scale: mmToPt(module), color: ink })
  } else {
    // Cannot happen for a saved code (serialize drops it); a grey cross rather than a silent gap.
    const grey = color('#999999')
    page.drawLine({ start: { x: 0, y: 0 }, end: { x: w, y: h }, thickness: 1, color: grey })
    page.drawLine({ start: { x: 0, y: h }, end: { x: w, y: 0 }, thickness: 1, color: grey })
  }
  const text = cleanQrCaption(el.caption ?? '')
  ctx.deps.trace?.({ page: ctx.pageIndex, type: 'qr', url: el.url, ...(text ? { caption: text } : {}) })
  if (caption && text) {
    return drawCentredLine(ctx, text, STYLES[ctx.book.theme].bodyFont, QR_CAPTION_PT, mmToPt(caption.x), h - mmToPt(caption.y + caption.h), mmToPt(caption.w), mmToPt(caption.h), QR_INK, LINE_HEIGHT)
  }
}

// ---- Travel pieces -------------------------------------------------------------------------------

/** Path numbers: 4 decimals of a mm, never in exponent form (the SVG path reader wants plain decimals). */
const n4 = (v: number) => String(+v.toFixed(4))

/** SVG `<rect rx>` as a path, starting where SVG starts it (x + r, y) and going the same way, so dashes line up. */
function rectPath(b: Box, radius: number): string {
  const r = Math.max(0, Math.min(radius, b.w / 2, b.h / 2))
  const x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h
  if (r === 0) return `M${n4(x0)} ${n4(y0)} L${n4(x1)} ${n4(y0)} L${n4(x1)} ${n4(y1)} L${n4(x0)} ${n4(y1)} Z`
  const k = r * (1 - KAPPA)
  const p = (...v: number[]) => v.map(n4).join(' ')
  return [
    `M${p(x0 + r, y0)}`, `L${p(x1 - r, y0)}`, `C${p(x1 - k, y0, x1, y0 + k, x1, y0 + r)}`,
    `L${p(x1, y1 - r)}`, `C${p(x1, y1 - k, x1 - k, y1, x1 - r, y1)}`,
    `L${p(x0 + r, y1)}`, `C${p(x0 + k, y1, x0, y1 - k, x0, y1 - r)}`,
    `L${p(x0, y0 + r)}`, `C${p(x0, y0 + k, x0 + k, y0, x0 + r, y0)}`, 'Z',
  ].join(' ')
}

/** SVG `<circle>` as four quarter Béziers, starting at (cx + r, cy) like SVG. */
function circlePath(cx: number, cy: number, r: number): string {
  const k = r * KAPPA
  const p = (...v: number[]) => v.map(n4).join(' ')
  return [
    `M${p(cx + r, cy)}`, `C${p(cx + r, cy + k, cx + k, cy + r, cx, cy + r)}`, `C${p(cx - k, cy + r, cx - r, cy + k, cx - r, cy)}`,
    `C${p(cx - r, cy - k, cx - k, cy - r, cx, cy - r)}`, `C${p(cx + k, cy - r, cx + r, cy - k, cx + r, cy)}`, 'Z',
  ].join(' ')
}

/**
 * A travel piece from the same parts the editor draws (pieceParts), in order. Shapes are SVG paths in mm, y down
 * from the piece's top-left: drawSvgPath at the frame's top-left with scale pt-per-mm (its own y flip turns y down
 * into the frame's y up), so line widths and dashes are in mm as on screen. Icons are the bundled stickers in their
 * box; text is fitSlot's glyph lines at FittedText's offsets, flipped to y up.
 */
async function drawPiece(ctx: DrawContext, el: Extract<Element, { type: 'piece' }>, _w: number, h: number) {
  const { page } = ctx
  const s = mmToPt(1)
  const shape = (d: string, p: { fill?: string; stroke?: string; strokeW?: number; dash?: number[] }) => {
    if (!p.fill && !p.stroke) return
    page.drawSvgPath(d, {
      x: 0, y: h, scale: s,
      ...(p.fill ? { color: color(p.fill) } : {}),
      ...(p.stroke ? { borderColor: color(p.stroke), borderWidth: p.strokeW ?? 1 } : {}),
      ...(p.stroke && p.dash ? { borderDashArray: p.dash } : {}),
    })
  }
  for (const p of pieceParts(el, ctx.book.theme, langOf(ctx.book))) {
    switch (p.shape) {
      case 'rect': shape(rectPath(p.box, p.radius), p); break
      case 'path': shape(p.d, p); break
      case 'line': shape(`M${n4(p.from.x)} ${n4(p.from.y)} L${n4(p.to.x)} ${n4(p.to.y)}`, { ...p, fill: undefined }); break
      case 'circle': shape(circlePath(p.centre.x, p.centre.y, p.r), p); break
      case 'icon': {
        const b = frameRect(p.box, h)
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, 1, b.x, b.y))
        try { await drawStickerId(ctx, icon(p.twemoji), p.box, b.w, b.h) } finally { page.pushOperators(popGraphicsState()) }
        break
      }
      case 'slot': {
        await withFonts(ctx, p.font, p.text, (fonts) => {
          const fit = fitSlot(p, ctx.deps.fonts, fonts.device)
          if (!fit) return
          const ink = color(p.color)
          const y0 = mmToPt(p.box.y + fit.top) + fit.baselinePt
          const lines = fit.lines.map((l, i) => ({ d: l.d, pics: l.pics, x: mmToPt(p.box.x) + l.x, y: h - (y0 + i * fit.lineHeightPt) }))
          return withLetters(ctx, lines, { font: p.font, sizePt: fit.sizePt, color: p.color }, () => {
            for (const l of lines) if (l.d) page.drawSvgPath(l.d, { x: l.x, y: l.y, color: ink })
          })
        })
        ctx.deps.trace?.({ page: ctx.pageIndex, type: 'text', text: p.text })
        break
      }
    }
  }
}
