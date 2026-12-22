// The Book style panel (toolbar "Book style", or "Open Book style" on the cover and back): the four styles as
// small previews of the cover and a content page, the cover picker (design, cloth colour, illustration and cover
// photo), and Fill/Refill for the back cover. Every change applies at once, as one undo step, and shows live on the
// spread behind the panel.
import { ImageIcon, Palette } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { applyLook, lookOf } from '../../core/bookLook'
import { headingsToChange, putPlacesInHeadings } from '../../core/dayPlace'
import { ILLUSTRATIONS, ILLUSTRATION_LABEL } from '../../core/illustrations'
import { fillBackCover, isBackElement } from '../../core/layout/backCover'
import { LANGS, LANG_LABEL, LANG_NAME, langOf, type LangId } from '../../core/lang'
import { setLanguage } from '../../core/language'
import { applyStyle, coverHeroId, setCoverDesign, setCoverPhoto } from '../../core/look'
import type { MediaItem } from '../../core/media'
import type { Book, CoverDesign, IllustrationId, Page, StyleId } from '../../core/model'
import { paperBase } from '../../core/paper'
import { CLOTH_COLOURS } from '../../core/style'
import { STYLES, coverPaper, currentCover } from '../../core/styles'
import { defaultLookName, LOOK_NAME_MAX, LOOKS_FULL, saveLook } from '../../platform/looks'
import { Button, Modal } from '../kit'
import { chosenLook, FROM_FILE, FROM_FILE_LABEL, LooksDialog, reasonOf, useSavedLooks } from '../LooksDialog'
import { pageSizeLabel } from '../PageSizeSetting'
import { PageView, background } from '../render/PageView'
import { illustrationUrl } from '../render/paperAssets'
import { usePhotoUrl } from '../assets'
import { useBook } from '../useBook'
import { MenuButton, type MenuItem } from './MenuButton'
import { SwatchGroup, capitalise, type SwatchOption } from './PagePaper'
import { PhotoPicker } from './PhotoPicker'

/** Width (px) of each page in a style preview. */
const PREVIEW_W = 64
/** px/mm of the cover design swatches. */
const SWATCH_SCALE = 1.5

const STYLE_IDS = Object.keys(STYLES) as StyleId[]
/** At most one "before the style" version this often, so trying styles one after another keeps one. */
const STYLE_VERSION_MS = 2 * 60 * 1000

const DESIGNS: [CoverDesign, string][] = [['kraft', 'Kraft'], ['cloth', 'Cloth'], ['photo', 'Photo'], ['illustrated', 'Illustrated']]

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
}

export function BookStylePanel({ onClose, returnFocusTo, items }: Props) {
  const { book, apply, keepVersion } = useBook()
  const titleId = useId()
  // A style or cover design change keeps the book as a version first, throttled (in the provider, so closing the
  // panel does not restart it). Choosing what is already in use changes nothing worth keeping.
  const restyle = (op: Parameters<typeof apply>[0], same: boolean) => {
    if (!same) void keepVersion('before-style', undefined, { throttleMs: STYLE_VERSION_MS })
    apply(op)
  }
  const backHintId = useId()
  const [picking, setPicking] = useState(false)
  /** The last "Put place names" click: how many headings it changed and how many were left to change after it. */
  const [renamed, setRenamed] = useState<{ count: number; left: number } | null>(null)
  const photoButton = useRef<HTMLButtonElement>(null)
  const manageButton = useRef<HTMLButtonElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const top = usePanelTop()
  const looks = useLooks(items)
  const cancelNaming = () => { looks.setNaming(null); saveButton.current?.focus() }

  // Each style's look of this book, recomputed only when the book changes.
  const styled = useMemo(() => new Map(STYLE_IDS.map((id) => [id, applyStyle(id)(book)])), [book])

  const coverPage = book.pages.find((p) => p.kind === 'cover')
  const design = currentCover(book)
  const heroId = coverHeroId(book)
  const hero = usePhotoUrl(heroId ?? '')
  const clothHex = design === 'cloth' && coverPage ? paperBase('cloth', coverPage.paperColor).toLowerCase() : null
  const clothName = clothHex ? Object.keys(CLOTH_COLOURS).find((k) => CLOTH_COLOURS[k].toLowerCase() === clothHex) ?? null : null
  const illustration: IllustrationId | null = design === 'illustrated' ? book.cover?.illustration ?? coverPage?.illustration ?? 'mountains' : null

  const swatch = (patch: ReturnType<typeof coverPaper>): CSSProperties =>
    background({ id: 'swatch', kind: 'cover', elements: [], ...patch }, book, SWATCH_SCALE)
  const artIcon = (id: IllustrationId) => <img src={illustrationUrl(id)} alt="" className="tb-bookstyle__art" draggable={false} />

  const designOptions: SwatchOption<CoverDesign>[] = DESIGNS.map(([d, label]) => ({
    value: d, label,
    // Photo shows the cover photo itself once it has loaded (on the cover's dark ground it would read as a black box).
    style: d === 'photo' && heroId && hero.state === 'ready'
      ? { backgroundImage: `url("${hero.value}")`, backgroundSize: 'cover', backgroundPosition: 'center' }
      : swatch(coverPaper({ design: d, clothColor: d === 'cloth' ? clothHex ?? CLOTH_COLOURS.charcoal : undefined })),
    icon: d === 'photo' ? (heroId && hero.state === 'ready' ? undefined : <ImageIcon className="tb-paper__icon" />)
      : d === 'illustrated' ? artIcon(illustration ?? 'mountains') : undefined,
    ...(d === 'photo' && !heroId ? { disabled: true, title: book.photos.length ? 'Choose a cover photo first' : 'Add a photo to the book first' } : {}),
  }))
  const clothOptions: SwatchOption<string>[] = Object.entries(CLOTH_COLOURS).map(([name, hex]) =>
    ({ value: name, label: capitalise(name), style: swatch({ background: 'cloth', paperColor: hex }) }))
  const artOptions: SwatchOption<IllustrationId>[] = ILLUSTRATIONS.map((id) =>
    ({ value: id, label: ILLUSTRATION_LABEL[id], style: swatch(coverPaper({ design: 'illustrated' })), icon: artIcon(id) }))

  const backPage = book.pages.find((p) => p.kind === 'back')
  const backFilled = !!backPage?.elements.some(isBackElement)

  const headings = headingsToChange(book)
  // An undo (or any edit) that changes what is left to change makes the old count wrong, so drop it.
  if (renamed && renamed.left !== headings) setRenamed(null)
  const headingHintId = useId()
  const langHintId = useId()
  const langNoteId = useId()
  const lang = langOf(book)
  // An older English book has nothing to rewrite, and Rebuild layout would replace its edited pages for nothing.
  const showLangNote = book.pages.length > 0 && !book.langReady && lang !== 'en'

  const scale = PREVIEW_W / book.trim.w

  return (
    <>
      <Modal labelledBy={titleId} className="tb-bookstyle" backdropClassName="tb-dialog-backdrop--clear tb-bookstyle-backdrop"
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
                onClick={() => restyle(applyStyle(id), id === book.theme)}>
                <span className="tb-bookstyle__preview" aria-hidden="true">
                  {previewPages(b).map((p) => (
                    <PageView key={p.id} page={p} book={b} scale={scale} data-testid="style-preview" className="tb-bookstyle__page" />
                  ))}
                </span>
                <span className="tb-bookstyle__name">{STYLES[id].label}</span>
              </button>
            )
          })}
        </div>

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

        <h3 className="tb-editor__section">Cover</h3>
        <SwatchGroup label="Design" options={designOptions} value={design} className="tb-bookstyle__designs"
          onSelect={(d) => restyle(setCoverDesign(d), d === design)} />
        {design === 'cloth' && (
          <SwatchGroup label="Cloth colour" options={clothOptions} value={clothName} className="tb-paper__options--colours"
            onSelect={(name) => restyle(setCoverDesign('cloth', { clothColor: CLOTH_COLOURS[name] }), name === clothName)} />
        )}
        {design === 'illustrated' && (
          <SwatchGroup label="Illustration" options={artOptions} value={illustration} className="tb-bookstyle__arts"
            onSelect={(id) => restyle(setCoverDesign('illustrated', { illustration: id }), id === illustration)} />
        )}
        <Button ref={photoButton} size="sm" icon={<ImageIcon />} disabled={book.photos.length === 0}
          title={book.photos.length === 0 ? 'Add a photo to the book first' : undefined}
          onClick={() => setPicking(true)}>Cover photo</Button>

        {backPage && (
          <>
            <h3 className="tb-editor__section">Back cover</h3>
            <Button size="sm" aria-describedby={backHintId} onClick={() => apply(fillBackCover(items))}>
              {backFilled ? 'Refill the back cover' : 'Fill the back cover'}
            </Button>
            <p id={backHintId} className="tb-hint">Replaces the blurb, photos and marks it made; anything you added stays</p>
          </>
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
        <PhotoPicker photos={book.photos} current={heroId ?? undefined} returnFocusTo={photoButton}
          onCancel={() => setPicking(false)}
          onPick={(id) => { setPicking(false); apply(setCoverPhoto(id)) }} />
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
    void keepVersion('before-look')
    apply(applyLook(c.look, { pageSize: false, items }))
    const t = c.look.trim
    const sameSize = Math.abs(t.w - book.trim.w) < 0.01 && Math.abs(t.h - book.trim.h) < 0.01
    setMessage(sameSize ? `Used "${c.name}".` : `Used "${c.name}". The page size stays at ${pageSizeLabel(book.trim)}; change it under Page size.`)
  }

  return { saved, reload, menu, naming, setNaming, startSaving, save, use, managing, setManaging, message }
}
