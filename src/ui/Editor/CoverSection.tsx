// The Front cover and Back cover sections of the Book style panel. Both have the same controls in the same order, and
// show only those the chosen design uses: design, colour, pattern or illustration, title place (front), photo buttons
// and what's on it (back). Each change is one undo step.
import { ImageIcon } from 'lucide-react'
import { useDeferredValue, useId, useMemo, type CSSProperties, type ReactNode } from 'react'
import { DEFAULT_COVER_COLOUR, isColourDesign, isVeryDark } from '../../core/coverColour'
import { coverSlots, designProblem, shownChoice, usablePhotos } from '../../core/coverPhotos'
import { ILLUSTRATIONS, ILLUSTRATION_LABEL } from '../../core/illustrations'
import { backParts, fillBackCover, isBackElement, setBackPart } from '../../core/layout/backCover'
import { hasNoPhoto, titleAtOf, titlePlaces, type CoverSide } from '../../core/layout/coverLayout'
import {
  coverHeroId, setBackCollageCount, setBackColor, setBackDesign, setBackPattern, setCollageCount, setCoverColor, setCoverDesign, setCoverPattern, setTitlePlace,
} from '../../core/look'
import type { MediaItem } from '../../core/media'
import { PATTERN_IDS, type BackPart, type Book, type CoverDesign, type Page, type PatternId, type TitlePlace } from '../../core/model'
import type { ApplyOptions, Op } from '../../core/ops'
import { paperBase } from '../../core/paper'
import { PAPER } from '../../core/style'
import { usePhotoUrl } from '../assets'
import { Button } from '../kit'
import { PageView, background } from '../render/PageView'
import { illustrationUrl } from '../render/paperAssets'
import { useBook } from '../useBook'
import { CoverColours } from './CoverColours'
import { SwatchGroup, type SwatchOption } from './PagePaper'

/** The longer side (px) of a design's page in its tile. */
const TILE = 56
/** px/mm of the pattern swatches: enough of the page to tell the pattern, large enough to see its dots and lines. */
const PATTERN_SCALE = 0.5

type BackDesign = CoverDesign | 'same'
const DESIGNS: readonly (readonly [CoverDesign, string])[] = [
  ['kraft', 'Kraft'], ['cloth', 'Cloth'], ['plain', 'Plain colour'], ['photo', 'Photo'], ['split', 'Colour and photo'], ['framed', 'Framed photo'],
  ['window', 'Round photo'], ['collage', 'Photo collage'], ['pattern', 'Pattern'], ['illustrated', 'Illustrated'],
]
const PATTERN_LABEL: Record<PatternId, string> = { contours: 'Contours', stripes: 'Stripes', dots: 'Dots' }
const PLACE_LABEL: Record<TitlePlace, string> = { top: 'Top', middle: 'Middle', bottom: 'Bottom' }
const PARTS: readonly (readonly [BackPart, string])[] = [
  ['blurb', 'Blurb'], ['photos', 'Photos'], ['facts', 'Trip facts'], ['barcode', 'Barcode and year'], ['until', 'Until the next trip'], ['made', 'Made with Travel Book'],
]
const DARK_HINT = 'Large dark areas can print streaky and show scratches. A test print helps.'

/** A cover's page in `b` as a tile shows it. Its elements go by their place, so a new book does not load their photos anew. */
function tilePage(b: Book, kind: Page['kind']): Page | null {
  const page = b.pages.find((p) => p.kind === kind)
  return page ? { ...page, elements: page.elements.map((e, i) => ({ ...e, id: `tile-${i}` })) } : null
}

interface Props {
  side: CoverSide
  /** The id of the section's heading, which takes focus when the panel opens at it. */
  headingId: string
  items: MediaItem[]
  /** Applies a change of how the book looks, after keeping a version of it. */
  restyle(op: Op, opts?: ApplyOptions): void
  /** Called with each use of a control that changes this cover. */
  onUse(): void
  /** Opens the photo picker for photo `slot` of this cover. */
  onPickPhoto(slot: number, opener: HTMLElement): void
}

export function CoverSection({ side, headingId, items, restyle: restyleBook, onUse, onPickPhoto }: Props) {
  const { book, apply: applyToBook } = useBook()
  const restyle = (op: Op, opts?: ApplyOptions) => { onUse(); restyleBook(op, opts) }
  const apply = (op: Op) => { onUse(); applyToBook(op) }
  const reasonId = useId()
  const front = side === 'front'
  const page = book.pages.find((p) => p.kind === (front ? 'cover' : 'back'))
  const cover = shownChoice(book, side)
  const value: BackDesign = front || book.backCover?.design ? cover.design : 'same'
  const design = value === 'same' ? null : value
  const setDesign = (d: BackDesign): Op => (front ? setCoverDesign(d as CoverDesign, { items }) : setBackDesign(d, items))

  // The tiles are worked out behind the change itself, so a drag in the colour box is not held up.
  const later = useDeferredValue(book)
  const tiles = useMemo(() => new Map((front ? DESIGNS.map(([d]) => d) : ['same' as const, ...DESIGNS.map(([d]) => d)]).map((d) => {
    const b = d !== 'same' && designProblem(later, d, side) ? null : (front ? setCoverDesign(d as CoverDesign, { items }) : setBackDesign(d, items))(later)
    return [d, b && { book: b, page: tilePage(b, front ? 'cover' : 'back') }]
  })), [later, items, front, side])

  const tile = (d: BackDesign, label: string): SwatchOption<BackDesign> => {
    const problem = d === 'same' || d === value ? null : designProblem(book, d, side)
    const shown = tiles.get(d)
    return {
      value: d, label, style: {},
      icon: shown?.page && !problem
        ? <PageView page={shown.page} book={shown.book} scale={TILE / Math.max(book.trim.w, book.trim.h)}
            // A whole page of the pattern this small is a blur, hard to tell from the plain colour.
            style={d === 'pattern' ? background(shown.page, shown.book, PATTERN_SCALE) : undefined} data-testid="design-preview" className="tb-bookstyle__page" />
        : <ImageIcon className="tb-paper__icon" />,
      ...(problem ? { disabled: true, title: problem } : {}),
    }
  }
  const designs = [...(front ? [] : [tile('same', 'Same as front')]), ...DESIGNS.map(([d, label]) => tile(d, label))]
  const greyed = designs.filter((o) => o.disabled)

  const colour = design === 'cloth' ? paperBase('cloth', page?.background === 'cloth' ? page.paperColor : cover.clothColor)
    : design && isColourDesign(design) ? cover.color ?? DEFAULT_COVER_COLOUR : null
  const swatch = (patch: Partial<Page>, scale: number): CSSProperties =>
    background({ id: 'swatch', kind: 'cover', background: 'plain', elements: [], ...patch }, book, scale)

  const places = front && design ? titlePlaces(design) : []
  const photos = design && !hasNoPhoto(design, side) ? coverSlots(book, side).shown : []
  // A front without a photo also has the button when the greyed designs ask for one.
  const asked = front && photos.length === 0 && book.photos.length > 0 && usablePhotos(book) === 0
  const buttons = asked ? [undefined] : photos

  return (
    <section aria-labelledby={headingId} className="tb-cover">
      <h3 id={headingId} tabIndex={-1} className="tb-editor__section">{front ? 'Front cover' : 'Back cover'}</h3>
      <SwatchGroup label="Design" options={designs} value={value} className="tb-cover__designs" describedBy={greyed.length ? reasonId : undefined} again
        onSelect={(d) => restyle(setDesign(d))} />
      {greyed.length > 0 && (
        <p id={reasonId} className="tb-hint tb-cover__reason">{`${greyed.length > 1 ? 'Designs with a photo' : greyed[0].label}: ${greyed[0].title}`}</p>
      )}

      {colour && (
        <CoverColours side={side} colour={colour} cloth={design === 'cloth'} photoId={coverHeroId(book, side)}
          setColour={(hex) => (front ? setCoverColor(hex) : setBackColor(hex, items))} onChange={restyle} />
      )}
      {/* Always there, so that a screen reader says the hint when it comes. */}
      <p role="status" className="tb-hint tb-cover__status">{colour && isVeryDark(colour) ? DARK_HINT : ''}</p>

      {design === 'pattern' && (
        <SwatchGroup label="Pattern" value={cover.pattern ?? 'contours'} className="tb-cover__patterns"
          options={PATTERN_IDS.map((id) => ({ value: id, label: PATTERN_LABEL[id], style: swatch({ paperColor: colour!, pattern: id }, PATTERN_SCALE) }))}
          onSelect={(id) => restyle(front ? setCoverPattern(id) : setBackPattern(id, items))} />
      )}
      {design === 'illustrated' && (
        <SwatchGroup label="Illustration" value={cover.illustration ?? page?.illustration ?? 'mountains'} className="tb-bookstyle__arts"
          options={ILLUSTRATIONS.map((id) => ({ value: id, label: ILLUSTRATION_LABEL[id], style: { background: PAPER }, icon: <img src={illustrationUrl(id)} alt="" className="tb-bookstyle__art" draggable={false} /> }))}
          onSelect={(illustration) => restyle(front ? setCoverDesign('illustrated', { illustration }) : setBackDesign('illustrated', items, { illustration }))} />
      )}
      {places.length > 1 && (
        <SwatchGroup label="Title place" value={titleAtOf(cover)}
          options={places.map((at) => ({ value: at, label: PLACE_LABEL[at], style: {}, icon: <span className={`tb-cover__place tb-cover__place--${at}`} /> }))}
          onSelect={(at) => apply(setTitlePlace(at))} />
      )}

      {design === 'collage' && (
        <SwatchGroup label="Number of photos" value={String(photos.length)} again
          options={([2, 3, 4] as const).map((n) => ({
            value: String(n), label: String(n), style: {}, icon: <CollageDrawing n={n} />,
            ...(n > book.photos.length ? { disabled: true, title: 'Add another photo to the book first' } : {}),
          }))}
          onSelect={(n) => { const k = Number(n) as 2 | 3 | 4; apply(front ? setCollageCount(k, items) : setBackCollageCount(k, items)) }} />
      )}
      {buttons.length > 0 && (
        <div className="tb-editor__actions">
          {buttons.map((id, i) => (
            <Button key={i} size="sm" icon={<ButtonPhoto id={id} />} disabled={book.photos.length === 0}
              title={book.photos.length === 0 ? 'Add a photo to the book first' : undefined}
              onClick={(e) => onPickPhoto(i, e.currentTarget)}>{i ? `Photo ${i + 1}` : front ? 'Cover photo' : 'Back cover photo'}</Button>
          ))}
          {book.photos.length === 0 && <span className="tb-why">Add a photo to the book first</span>}
        </div>
      )}
      {!front && <BackContents items={items} apply={apply} />}
    </section>
  )
}

/** A collage of `n` photos, drawn small. */
const CollageDrawing = ({ n }: { n: 2 | 3 | 4 }): ReactNode => (
  <span className={`tb-cover__cells tb-cover__cells--${n}`}>{Array.from({ length: n }, (_, i) => <span key={i} />)}</span>
)

/** The photo a button changes, or a picture icon while there is none to show. */
function ButtonPhoto({ id }: { id: string | undefined }) {
  const src = usePhotoUrl(id ?? '')
  return src.state === 'ready' ? <img src={src.value} alt="" draggable={false} className="tb-cover__thumb" /> : <ImageIcon />
}

/** What's on the back: a tick box for each part the app makes, and Fill or Refill under them. */
function BackContents({ items, apply }: { items: MediaItem[]; apply(op: Op): void }) {
  const { book } = useBook()
  const id = useId(), hintId = useId()
  const parts = useMemo(() => backParts(book, items), [book, items])
  const filled = !!book.pages.find((p) => p.kind === 'back')?.elements.some(isBackElement)
  return (
    <>
      <fieldset className="tb-cover__parts">
        <legend className="tb-paper__label">What&apos;s on it</legend>
        {PARTS.map(([part, label]) => {
          const { on, problem } = parts[part]
          return (
            <div key={part} className="tb-cover__part">
              {/* One that can't be ticked keeps focus and its place in the tab order, so its reason can be heard. */}
              <label aria-disabled={problem ? true : undefined}>
                <input type="checkbox" checked={on} aria-disabled={problem ? true : undefined} aria-describedby={problem ? `${id}-${part}` : undefined}
                  onChange={(e) => { if (!problem) apply(setBackPart(part, e.target.checked, items)) }} />
                <span>{label}</span>
              </label>
              {problem && <span id={`${id}-${part}`} className="tb-hint tb-cover__why">{problem}</span>}
            </div>
          )
        })}
      </fieldset>
      <Button size="sm" aria-describedby={hintId} onClick={() => apply(fillBackCover(items))}>
        {filled ? 'Refill the back cover' : 'Fill the back cover'}
      </Button>
      <p id={hintId} className="tb-hint">Replaces the blurb, photos and marks it made; anything you added stays</p>
    </>
  )
}
