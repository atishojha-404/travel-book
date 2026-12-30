import { Fragment, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import type { Book, Box, Element, Page, PatternId } from '../../core/model'
import { langOf } from '../../core/lang'
import { pageMark } from '../../core/layout/pageNumbers'
import { pageSide } from '../../core/layout/spreads'
import { bleedBox, safeBox } from '../../core/units'
import { ILLUSTRATION_MAX_FRACTION } from '../../core/illustrations'
import { DOT_DIAMETER_MM, WEAVE_PITCH_MM, WEAVE_WIDTH_MM, paperSpec, type PaperSpec } from '../../core/paper'
import { patternSvg } from '../../core/pattern'
import { LINE_ALPHA, LINE_PITCH_MM, LINE_RGB, LINE_WIDTH_MM } from '../../core/style'
import { usePhotoUrl } from '../assets'
import { boxStyle, trimClipPath } from './common'
import { PageNumber } from './PageNumber'
import { PhotoEl } from './PhotoEl'
import { DoodleView } from './DoodleEl'
import { QrEl } from './QrEl'
import { PieceEl } from './PieceEl'
import { StampEl } from './StampEl'
import { StickerEl } from './StickerEl'
import { illustrationUrl, paperUrl } from './paperAssets'
import { TapeEl } from './TapeEl'
import { TextEl } from './TextEl'

/** px/mm below which cloth is drawn as its base colour alone. */
export const WEAVE_MIN_SCALE = 2

/** The editor's "How it will print" view: paper looks a little darker and less saturated than a screen. Screen only. */
export const PRINT_PREVIEW_FILTER = 'brightness(0.88) saturate(0.9)'

/** A cover pattern's lines are drawn at least this wide (px), so a thumbnail still shows them. */
const PATTERN_MIN_PX = 0.5
const patternUrls = new Map<string, string>()
const PATTERN_URLS_MAX = 24

/** The pattern as an image of the bleed box. Kept, as a page asks for it again on every change in the editor. */
function patternUrl(id: PatternId, book: Book, ink: string, scale: number): string {
  const { trim, bleed } = book
  const minWidth = Math.round((PATTERN_MIN_PX / scale) * 10) / 10
  const key = `${id} ${trim.w} ${trim.h} ${bleed} ${ink} ${minWidth}`
  let url = patternUrls.get(key)
  if (!url) {
    url = `url("data:image/svg+xml,${patternSvg(id, trim, bleed, ink, minWidth).replace(/[%#<>" ]/g, encodeURIComponent)}")`
    if (patternUrls.size >= PATTERN_URLS_MAX) patternUrls.clear()
    patternUrls.set(key, url)
  }
  return url
}

export function background(page: Page, book: Book, scale: number): CSSProperties {
  const spec = paperSpec(page, book)
  const kind = page.background
  if (spec.cover) {
    const b = book.bleed * scale
    return {
      backgroundColor: spec.base,
      backgroundImage: patternUrl(spec.cover, book, spec.ink, scale),
      backgroundSize: `${book.trim.w * scale + 2 * b}px ${book.trim.h * scale + 2 * b}px`,
      backgroundPosition: `${-b}px ${-b}px`,
      backgroundRepeat: 'no-repeat',
    }
  }
  if (kind === 'kraft' || kind === 'plain') return { background: spec.base }
  const p = LINE_PITCH_MM * scale
  const lw = Math.max(1, LINE_WIDTH_MM * scale)
  const ink = `rgba(${LINE_RGB.join(', ')}, ${LINE_ALPHA})`
  const hLines = `repeating-linear-gradient(to bottom, transparent 0, transparent ${p - lw}px, ${ink} ${p - lw}px, ${ink} ${p}px)`
  switch (spec.pattern) {
    case 'dots': {
      // At least 1 px in radius, so the dots still read at editor zoom (about 2 px/mm).
      const r = Math.max(1, (DOT_DIAMETER_MM / 2) * scale)
      return {
        backgroundColor: spec.base,
        backgroundImage: `radial-gradient(circle at ${p / 2}px ${p / 2}px, ${spec.ink} 0, ${spec.ink} ${r}px, transparent ${r}px, transparent ${p}px)`,
        backgroundSize: `${p}px ${p}px`,
        backgroundPosition: `${p / 2}px ${p / 2}px`,
      }
    }
    case 'grid': {
      // The opaque pre-blended ink: translucent lines would darken where they cross, unlike the PDF's flat grid.
      const line = (dir: string) => `repeating-linear-gradient(${dir}, transparent 0, transparent ${p - lw}px, ${spec.ink} ${p - lw}px, ${spec.ink} ${p}px)`
      return { backgroundColor: spec.base, backgroundImage: `${line('to bottom')}, ${line('to right')}` }
    }
    case 'weave': {
      // Below this scale the 1 mm weave is a pixel or two apart and would fill in as solid ink (swatches, thumbnails).
      if (scale < WEAVE_MIN_SCALE) return { backgroundColor: spec.base }
      const wp = WEAVE_PITCH_MM * scale
      const wl = Math.max(1, WEAVE_WIDTH_MM * scale)
      const line = (dir: string) => `repeating-linear-gradient(${dir}, transparent 0, transparent ${wp - wl}px, ${spec.ink} ${wp - wl}px, ${spec.ink} ${wp}px)`
      return { backgroundColor: spec.base, backgroundImage: `${line('to bottom')}, ${line('to right')}` }
    }
    case 'lines': return { backgroundColor: spec.base, backgroundImage: hLines }
    default:
      // The base stays under the image, so a slow load shows cream rather than white.
      if (spec.texture) return { backgroundColor: spec.base, backgroundImage: `url(${paperUrl(spec.texture)})`, backgroundSize: 'cover', backgroundPosition: 'center' }
      return { backgroundColor: spec.base } // photo: its layers are PhotoPaper's
  }
}

/** An element's content, sized to fill its (already placed and rotated) box. */
export function ElementContent({ el, book, scale }: { el: Element; book: Book; scale: number }) {
  switch (el.type) {
    case 'photo': return <PhotoEl el={el} scale={scale} theme={book.theme} lang={langOf(book)} />
    case 'text': return <TextEl el={el} scale={scale} />
    case 'sticker': return <StickerEl el={el} userStickers={book.userStickers} />
    case 'tape': return <TapeEl el={el} />
    case 'stamp': return <StampEl el={el} scale={scale} />
    case 'qr': return <QrEl el={el} scale={scale} theme={book.theme} />
    case 'piece': return <PieceEl el={el} theme={book.theme} lang={langOf(book)} />
    case 'doodle': return <DoodleView el={el} />
  }
}

const layer: CSSProperties = { position: 'absolute', pointerEvents: 'none' }

/**
 * A page-sized clip holding a bleed-box-sized layer offset by the bleed, so what is cover-fitted inside it is fitted to
 * the bleed box as in the PDF; the page shows the trim, so the part in the bleed is clipped off.
 */
function BleedLayer({ book, scale, name, children }: { book: Book; scale: number; name: string; children(style: CSSProperties): ReactNode }) {
  const { w, h } = book.trim
  const b = book.bleed * scale
  return (
    <div data-testid={`${name}-clip`} style={{ ...layer, inset: 0, overflow: 'hidden' }}>
      {children({ ...layer, left: -b, top: -b, width: w * scale + 2 * b, height: h * scale + 2 * b })}
    </div>
  )
}

/** A trip photo as paper: the photo cover-fitted over the page, the white wash, then a cover's dark band. */
function PhotoPaper({ book, scale, photo, band }: { book: Book; scale: number; photo: { photoId: string; fade: number }; band: PaperSpec['band'] }) {
  const src = usePhotoUrl(photo.photoId)
  const [failed, setFailed] = useState<string | null>(null)
  const url = src.state === 'ready' && book.photos.some((p) => p.id === photo.photoId) && failed !== src.value ? src.value : null
  // Of the band, the part on the trim, as shares of the page's height.
  const bandTop = band ? Math.max(0, band.y / book.trim.h) : 0
  const bandBottom = band ? Math.min(1, (band.y + band.h) / book.trim.h) : 0
  if (!url) return null // the base tint shows through; no "Photo missing" box
  return (
    <>
      <BleedLayer book={book} scale={scale} name="paper-photo">
        {(box) => <img src={url} alt="" draggable={false} data-testid="paper-photo" onError={() => setFailed(url)}
          style={{ ...box, objectFit: 'cover', userSelect: 'none' }} />}
      </BleedLayer>
      {photo.fade > 0 && <div data-testid="paper-fade" style={{ ...layer, inset: 0, background: '#ffffff', opacity: photo.fade }} />}
      {band && <div data-testid="paper-band" style={{ ...layer, left: 0, top: bandTop && `${bandTop * 100}%`, width: '100%', height: `${(bandBottom - bandTop) * 100}%`, background: '#000000', opacity: band.opacity }} />}
    </>
  )
}

/** Draws its children cut off at the trim, along the box's (live) position and rotation. Visual only. */
export function TrimClip({ box, rotation, trim, scale, dim, turn, children }: { /** It turns itself: what it is in is not turned. */ turn?: string; box: Box; rotation: number; trim: { w: number; h: number }; scale: number; dim?: string; children: ReactNode }) {
  return <div data-testid="el-clip" data-print-dim={dim ? 'element' : undefined} style={{ position: 'absolute', inset: 0, clipPath: trimClipPath(box, rotation, trim, scale), filter: dim, transform: turn }}>{children}</div>
}

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  page: Page
  book: Book
  scale: number // px per mm
  showGuides?: boolean
  /** Wraps each element (the editor puts ElementBox here); default is a static placed box. */
  renderElement?: (el: Element, content: ReactNode) => ReactNode
  /** Drawn over everything, guides included (the editor's draw layer). */
  overlay?: ReactNode
  /** A CSS filter for the paper (the editor's "How it will print" view); the caller dims each element's content itself. */
  dim?: string
  /** A preview of what the book might be: without its page number. A page that is not in the book never has one. */
  preview?: boolean
}

export function PageView({ page, book, scale, showGuides = false, renderElement, overlay, dim, preview = false, style, ...rest }: Props) {
  const index = book.pages.findIndex((p) => p.id === page.id)
  const side = pageSide(Math.max(0, index))
  const mark = preview || index < 0 ? null : pageMark(book, page, index)
  const { w, h } = book.trim
  const guide = (b: { x: number; y: number; w: number; h: number }, border: string, name: string) => (
    <div data-guide={name} style={{ position: 'absolute', left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale, border, boxSizing: 'border-box', pointerEvents: 'none' }} />
  )
  const safe = safeBox(book, side)
  const spec = paperSpec(page, book)
  // A texture is its own bleed-box layer here (background() keeps it in the CSS for swatches and previews).
  const paper = spec.texture ? { backgroundColor: spec.base } : background(page, book, scale)
  return (
    <div data-testid="page" data-page-id={page.id} data-index={index} data-side={side} data-kind={page.kind}
      style={{ position: 'relative', width: w * scale, height: h * scale, flex: 'none', ...(dim ? {} : paper), ...style }} {...rest}>
      {/* The paper layers sit in one box, so a dimming filter reaches them but not the elements' selection chrome. */}
      <div data-print-dim={dim ? 'paper' : undefined} style={{ ...layer, inset: 0, ...(dim ? { ...paper, filter: dim } : {}) }}>
      {spec.texture && (
        <BleedLayer book={book} scale={scale} name="paper-texture">
          {(box) => <div data-testid="paper-texture" style={{ ...box, backgroundImage: `url(${paperUrl(spec.texture!)})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />}
        </BleedLayer>
      )}
      {spec.photo && <PhotoPaper book={book} scale={scale} photo={spec.photo} band={spec.band} />}
      {spec.illustration && (
        // A bleed-box-wide box two thirds of the trim tall, on the bleed box's bottom edge; contain + bottom keeps
        // the aspect (full bleed width, or two thirds tall and centred) — the box the PDF gets from illustrationBox.
        // The page shows the trim, so the part in the bleed is clipped off.
        <div data-testid="paper-illustration-clip" style={{ ...layer, inset: 0, overflow: 'hidden' }}>
          <img src={illustrationUrl(spec.illustration)} alt="" draggable={false} data-testid="paper-illustration"
            style={{ ...layer, left: -book.bleed * scale, bottom: -book.bleed * scale, width: (w + 2 * book.bleed) * scale, height: ILLUSTRATION_MAX_FRACTION * h * scale, objectFit: 'contain', objectPosition: 'center bottom', userSelect: 'none' }} />
        </div>
      )}
      {/* Nothing lies over it but what is being dragged there, which then covers it until it is let go. */}
      {mark && <PageNumber mark={mark} pageW={w} scale={scale} />}
      </div>
      {page.elements.map((el) => {
        // The drawing is cut off at the trim (the PDF's page shows the bleed, but print trims there); the element's own
        // box, outline and handles stay outside this wrapper, so they are never clipped. With renderElement the
        // caller clips (from its live box), so a gesture's clip follows the preview.
        const content = <ElementContent el={el} book={book} scale={scale} />
        return renderElement
          ? <Fragment key={el.id}>{renderElement(el, content)}</Fragment>
          : (
            <div key={el.id} data-testid="el" data-id={el.id} data-type={el.type} style={boxStyle(el.box, el.rotation, scale)}>
              <TrimClip box={el.box} rotation={el.rotation} trim={book.trim} scale={scale}>{content}</TrimClip>
            </div>
          )
      })}
      {showGuides && (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {guide(bleedBox(book), '1px dashed #d0453a99', 'bleed')}
          {guide({ x: 0, y: 0, w, h }, '1px solid #0006', 'trim')}
          {guide(safe, '1px dashed #3a7bd099', 'safe')}
        </div>
      )}
      {overlay}
    </div>
  )
}
