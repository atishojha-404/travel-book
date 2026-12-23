// The Inspector's "Page N paper" section for the active page: the paper type, its tint or cloth colour, a trip
// photo as paper (Choose photo, Fade), and "Use on all <kind> pages". The cover and back are set in Book style.
// Swatch groups follow the ARIA radio pattern: one tab stop, arrow keys (and Home/End) move and select.
import { ImageIcon, Palette } from 'lucide-react'
import { useId, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import type { Page, PageKind, PaperKind } from '../../core/model'
import { paperForAll } from '../../core/bookLook'
import { paperOf, setPagePaper, type PaperPatch } from '../../core/ops'
import { DEFAULT_PHOTO_FADE, paperBase, withoutDefaultColour } from '../../core/paper'
import { CLOTH_COLOURS, PAPER_TINTS } from '../../core/style'
import { samePaper } from '../../core/styles'
import { usePhotoUrl } from '../assets'
import { Button, cx } from '../kit'
import { background } from '../render/PageView'
import { useBook } from '../useBook'

export const FADE_MAX = 0.8
/** px/mm of the swatches: two or three ruled lines in a swatch. */
const SWATCH_SCALE = 1.5

const TYPES: [PaperKind, string][] = [
  ['lined', 'Lined'], ['dotted', 'Dotted'], ['grid', 'Grid'], ['plain', 'Plain'], ['kraft', 'Kraft'],
  ['cloth', 'Cloth'], ['watercolour', 'Watercolour'], ['map', 'Old map'], ['photo', 'Photo'],
]

const KIND_WORDS: Partial<Record<PageKind, string>> = {
  content: 'content pages', notes: 'notes pages', crew: 'crew pages', dedication: 'dedication pages',
}

/** The colours a paper type comes in (name → hex), or null for the types that take none. */
export function swatchesFor(kind: PaperKind): Record<string, string> | null {
  if (kind === 'lined' || kind === 'dotted' || kind === 'grid' || kind === 'plain') return PAPER_TINTS
  return kind === 'cloth' ? CLOTH_COLOURS : null
}

/** A tinted paper as written to a page: the colour is left out when it is the type's default (as style papers are). */
const tinted = (kind: PaperKind, hex: string): PaperPatch => withoutDefaultColour({ background: kind, paperColor: hex })

/** The swatch name of the page's colour, if its type takes colours and the colour is one of them. */
function currentSwatch(page: Pick<Page, 'background' | 'paperColor'>, kind: PaperKind = page.background): string | null {
  const own = swatchesFor(page.background)
  const into = swatchesFor(kind)
  if (!own || !into) return null
  const cur = paperBase(page.background, page.paperColor).toLowerCase()
  return Object.keys(into).find((k) => into[k].toLowerCase() === cur) ?? null
}

/**
 * The paper a page gets when its type is switched: the tint stays if the new type offers it, else the default. Photo
 * paper keeps the page's tint (one of the paper tints) as the colour shown when the photo is missing.
 */
export function patchForType(page: Page, kind: PaperKind): PaperPatch {
  if (kind === 'photo') {
    const tint = swatchesFor(page.background) === PAPER_TINTS ? currentSwatch(page) : null
    return { ...tinted('photo', tint ? PAPER_TINTS[tint] : paperBase('photo')), bgFade: DEFAULT_PHOTO_FADE }
  }
  const keep = currentSwatch(page, kind)
  return keep ? tinted(kind, swatchesFor(kind)![keep]) : { background: kind }
}

/**
 * A page's photo paper with the given changes: on a photo page the fallback tint and the rest are kept; any other page
 * becomes photo paper (patchForType) in the same step, so picking a photo is one undo step.
 */
export function photoPatch(page: Page, change: { bgPhotoId?: string; bgFade?: number }): PaperPatch {
  if (page.background !== 'photo') return { ...patchForType(page, 'photo'), ...change }
  return { background: 'photo', paperColor: page.paperColor, bgPhotoId: page.bgPhotoId, bgFade: page.bgFade ?? DEFAULT_PHOTO_FADE, ...change }
}

export const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export interface SwatchOption<T> { value: T; label: string; style: CSSProperties; icon?: ReactNode; disabled?: boolean; title?: string }

/**
 * A labelled radiogroup of swatches. `by` says whether a click (or Space/Enter) or an arrow key chose it. With `again`
 * a click on the chosen one is passed on too, for a choice that can put things right. `describedBy`: the id of a note.
 */
export function SwatchGroup<T extends string>({ label, options, value, onSelect, className, describedBy, again = false }: {
  label: string; options: SwatchOption<T>[]; value: T | null; className?: string; describedBy?: string; again?: boolean
  onSelect(v: T, el: HTMLElement, by: 'pointer' | 'key'): void
}) {
  const id = useId()
  const refs = useRef(new Map<T, HTMLButtonElement>())
  const enabled = options.filter((o) => !o.disabled)
  const tabStop = options.find((o) => o.value === value && !o.disabled)?.value ?? enabled[0]?.value

  const onKeyDown = (e: KeyboardEvent, from: T) => {
    const n = enabled.length
    const at = enabled.findIndex((o) => o.value === from)
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at + 1) % n
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (Math.max(0, at) - 1 + n) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null
    if (to === null || n === 0) return
    e.preventDefault()
    e.stopPropagation() // the Editor's shortcuts (nudge, delete) are not for a swatch
    const o = enabled[to]
    const el = refs.current.get(o.value)!
    el.focus()
    if (o.value !== value) onSelect(o.value, el, 'key')
  }

  return (
    <div className="tb-paper__group">
      <span id={id} className="tb-paper__label">{label}</span>
      <div role="radiogroup" aria-labelledby={id} aria-describedby={describedBy} className={cx('tb-paper__options', className)}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === value} aria-disabled={o.disabled || undefined}
            title={o.title} tabIndex={o.value === tabStop ? 0 : -1} className="tb-paper__option"
            ref={(el) => { if (el) refs.current.set(o.value, el); else refs.current.delete(o.value) }}
            onClick={(e) => { if (!o.disabled && (again || o.value !== value)) onSelect(o.value, e.currentTarget, 'pointer') }}
            onKeyDown={(e) => onKeyDown(e, o.value)}>
            <span className="tb-paper__swatch" style={o.style} aria-hidden="true">{o.icon}</span>
            <span className="tb-paper__name">{o.label}</span>
          </button>
        ))}
      </div>
      {options.filter((o) => o.disabled && o.title).map((o) => <span key={o.value} className="tb-why">{o.label}: {o.title}</span>)}
    </div>
  )
}

export interface PagePaperProps {
  page: Page
  pageNumber: number
  /** Opens the photo picker for this page's paper; focus goes back to `opener` on close. */
  onChoosePhoto?(opener: HTMLElement): void
  /** Opens the Book style panel (the cover and back are set there). */
  onOpenBookStyle?(opener: HTMLElement): void
}

export function PagePaper({ page, pageNumber, onChoosePhoto, onOpenBookStyle }: PagePaperProps) {
  const { book, apply } = useBook()
  const headingId = useId()
  // One undo step per drag (or key press) of the Fade slider: the merge key changes on release.
  const fadeGesture = useRef(0)
  // Whether the background photo's file loads: after a reload a photo can still be in the book but gone from the folder.
  const bgSrc = usePhotoUrl(page.background === 'photo' ? page.bgPhotoId ?? '' : '')
  const heading = <h3 id={headingId} className="tb-editor__section">{`Page ${pageNumber} paper`}</h3>

  if (page.kind === 'cover' || page.kind === 'back') {
    return (
      <section aria-labelledby={headingId} className="tb-paper">
        {heading}
        <p className="tb-hint">Change the cover in Book style</p>
        {onOpenBookStyle && <Button size="sm" icon={<Palette />} onClick={(e) => onOpenBookStyle(e.currentTarget)}>Open Book style</Button>}
      </section>
    )
  }

  const swatch = (patch: PaperPatch): CSSProperties => background({ id: 'swatch', kind: 'content', elements: [], ...patch }, book, SWATCH_SCALE)
  const noPhotos = book.photos.length === 0
  const typeOptions: SwatchOption<PaperKind>[] = TYPES.map(([kind, label]) => ({
    value: kind, label, style: swatch(patchForType(page, kind)),
    icon: kind === 'photo' ? <ImageIcon className="tb-paper__icon" /> : undefined,
    ...(kind === 'photo' && noPhotos ? { disabled: true, title: 'Add a photo to the book first' } : {}),
  }))
  const setType = (kind: PaperKind, el: HTMLElement, by: 'pointer' | 'key') => {
    // Photo changes nothing until a photo is picked (cancel leaves the page as it was). Arrowing onto it only moves
    // focus, so no modal pops up; Enter, Space or a click opens the picker.
    if (kind === 'photo') { if (by === 'pointer') onChoosePhoto?.(el); return }
    apply(setPagePaper(page.id, patchForType(page, kind)))
  }

  const colours = swatchesFor(page.background)
  const colourOptions: SwatchOption<string>[] = colours
    ? Object.entries(colours).map(([name, hex]) => ({ value: name, label: capitalise(name), style: swatch(tinted(page.background, hex)) }))
    : []

  const photoMissing = page.background === 'photo' && !!page.bgPhotoId && (!book.photos.some((p) => p.id === page.bgPhotoId) || bgSrc.state === 'missing')
  const fade = page.bgFade ?? DEFAULT_PHOTO_FADE
  const pct = `${Math.round(fade * 100)}%`
  const release = () => { fadeGesture.current++ }

  const kindWords = KIND_WORDS[page.kind]
  const mine = paperOf(page)
  const allSame = book.pages.every((p) => p.kind !== page.kind || samePaper(p, mine))

  return (
    <section aria-labelledby={headingId} className="tb-paper">
      {heading}
      <SwatchGroup label="Paper type" options={typeOptions} value={page.background} onSelect={setType} />
      {colours && (
        <SwatchGroup key={page.background === 'cloth' ? 'cloth' : 'tint'} label={page.background === 'cloth' ? 'Cloth colour' : 'Tint'}
          options={colourOptions} value={currentSwatch(page)} className="tb-paper__options--colours"
          onSelect={(name) => apply(setPagePaper(page.id, tinted(page.background, colours[name])))} />
      )}
      {page.background === 'photo' && (
        <div className="tb-paper__photo">
          {photoMissing
            ? <p className="tb-paper__warn">Photo missing — choose another</p>
            : !page.bgPhotoId && <p className="tb-hint">No photo chosen yet.</p>}
          {onChoosePhoto && (
            <div className="tb-editor__actions">
              <Button size="sm" icon={<ImageIcon />} disabled={noPhotos} onClick={(e) => onChoosePhoto(e.currentTarget)}>Choose photo</Button>
            </div>
          )}
          <label className="tb-editor__field">
            <span className="tb-paper__fade-head"><span>Fade</span><output className="tb-paper__fade-value">{pct}</output></span>
            <input type="range" aria-label="Fade" aria-valuetext={pct} min={0} max={FADE_MAX} step={0.05} value={fade} className="tb-paper__fade"
              onChange={(e) => {
                const v = Math.round(Number(e.target.value) * 100) / 100
                if (Number.isFinite(v) && v !== fade) apply(setPagePaper(page.id, photoPatch(page, { bgFade: v })), { mergeKey: `fade:${page.id}:${fadeGesture.current}`, gesture: true })
              }}
              onPointerUp={release} onKeyUp={release} onBlur={release} />
          </label>
        </div>
      )}
      {kindWords && (
        <Button size="sm" variant="ghost" disabled={allSame} title={allSame ? `All ${kindWords} already use this paper` : undefined}
          onClick={() => apply(paperForAll(page.kind, mine))}>{`Use on all ${kindWords}`}</Button>
      )}
      {kindWords && allSame && <span className="tb-why">All {kindWords} already use this paper</span>}
    </section>
  )
}
