// Properties of the selected element. Typed fields commit on blur / Enter (not per keystroke),
// so each edit is one undo step.
import { Bold, Check, ClipboardPaste, Crop, Italic, ListChecks, MousePointerClick, Replace, Trash2 } from 'lucide-react'
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import type { Box, DoodleEl, QrEl, Element, FontId, Page, StyleId } from '../../core/model'
import type { MediaItem } from '../../core/media'
import { isPanoramaHalf, makePanorama, unmakePanorama } from '../../core/layout/panorama'
import { applyLayout } from '../../core/layout/pageLayouts'
import { filtersForAll, framesForAll } from '../../core/bookLook'
import { recolourDoodle, doodleColours } from '../../core/doodle'
import { setCrop, setPhotoBrighten, setPhotoFilter, setPhotoFrame, setPieceField, setTextLook, toggleTextLook, updateElement, type ApplyOptions, type Op, type TextLookPatch } from '../../core/ops'
import { PIECE_LABEL } from '../../core/pieces'
import { langOf } from '../../core/lang'
import { finishAnswer } from '../../core/prompts'
import { QR_CAPTION_MAX, QR_LINK_MESSAGE, cleanQrLink, qrPatch } from '../../core/qrCode'
import { pictureWindow } from '../../core/style'
import { LIMITS } from '../../core/serialize'
import { FONT_LABEL, FONT_STACK } from '../render/fonts'
import { loadFontsToChoose, relaid } from '../measureWriting'
import { Button, IconButton } from '../kit'
import { useBook } from '../useBook'
import { doodleSwatches } from './DrawBar'
import { CropTool } from './CropTool'
import { Field } from './Field'
import { PageLayout } from './PageLayout'
import { PagePaper, SwatchGroup } from './PagePaper'
import { PhotoLook, type PhotoLookProps } from './PhotoLook'
import { PieceFields } from './PieceFields'
import type { Selection } from './SpreadView'

function Select<T extends string>({ label, value, options, onChange, optionStyle }: { label: string; value: T; options: [T, string][]; onChange(v: T): void; optionStyle?(v: T): CSSProperties }) {
  return (
    <label className="tb-editor__field">
      <span>{label}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className="tb-select">
        {options.map(([v, l]) => <option key={v} value={v} style={optionStyle?.(v)}>{l}</option>)}
      </select>
    </label>
  )
}

/** Why Bold does nothing in Amatic SC. */
export const ALWAYS_BOLD = 'Amatic SC is always bold'

const stampLines = (v: string): string[] => v.split('\n').map((l) => l.trim()).filter(Boolean)

const num = (s: string, lo: number, hi: number): number | null => {
  const n = Number(s)
  return s.trim() !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null
}

/** The words; frame, filter, font and the like; the crop tool. Every control is in one of them. */
export type FieldsPart = 'text' | 'look' | 'crop'

interface InspectorProps {
  selection: Selection | null
  onDelete(): void
  onReplacePhoto?(opener: HTMLElement): void
  /** The active page: with nothing selected, its paper is shown. */
  page?: Page | null
  pageNumber?: number
  /** Opens the photo picker for the active page's paper. */
  onChoosePaperPhoto?(opener: HTMLElement): void
  /** Opens the Book style panel (shown on the cover and back pages). */
  onOpenBookStyle?(opener: HTMLElement): void
  /** The trip's photos, so a layout can fit a whole photo at its own shape. */
  items?: MediaItem[]
  /** Stores a writing prompt's edited answer (see finishAnswer); without it the answer is finished here. */
  onFinishAnswer?(elId: string, value: string, opts?: ApplyOptions): void
  /** Typing in the prompt line or answer `elId` starts or has ended (see Field). */
  onTyping?(elId: string, key: string, on: boolean): void
  /** Makes a change that may give the text other letters, on the page it is on by then; without it it is made here. */
  onLetters?(elId: string, change: (pageId: string) => Op): void
  /** The buttons for the selected element as a whole, in the panel. */
  arrange?: ReactNode
  /** Several are selected, or being chosen by one press after another (`picking`). */
  several?: { count: number; picking: boolean; onDone(): void } | null
  /** Starts choosing several. */
  onPickSeveral?(): void
  /** Set once something was copied. */
  onPaste?(): void
  /** Only these controls of the selected element, for a drawer; without it all of them, in the panel. */
  part?: FieldsPart
  /** The part's first field takes the focus. */
  takeFocus?: boolean
}

/** A page's layout and paper. */
export function PagePanel({ page, pageNumber, items, onChoosePaperPhoto, onOpenBookStyle }: Pick<InspectorProps, 'pageNumber' | 'items' | 'onChoosePaperPhoto' | 'onOpenBookStyle'> & { page: Page }) {
  const { book, apply } = useBook()
  return (
    <>
      <PageLayout key={`layout-${page.id}`} book={book} page={page} pageIndex={book.pages.indexOf(page)}
        onApply={(id) => apply(applyLayout(page.id, id, items))} onPanorama={() => apply(makePanorama(page.id))} />
      <PagePaper key={page.kind === 'cover' || page.kind === 'back' ? 'covers' : page.id} page={page} pageNumber={pageNumber ?? book.pages.indexOf(page) + 1}
        onChoosePhoto={onChoosePaperPhoto} onOpenBookStyle={onOpenBookStyle} />
    </>
  )
}

export function Inspector({ selection, onDelete, onReplacePhoto, page, pageNumber, onChoosePaperPhoto, onOpenBookStyle, items, onFinishAnswer, onTyping, onLetters, arrange, several, onPickSeveral, onPaste, part, takeFocus }: InspectorProps) {
  const { book } = useBook()
  const el = selection ? book.pages.find((p) => p.id === selection.pageId)?.elements.find((e) => e.id === selection.elId) : undefined

  if (part) return el && selection ? <SelectedFields key={el.id} {...{ el, selection, items, onDelete, onReplacePhoto, onFinishAnswer, onTyping, onLetters, part, takeFocus }} /> : null
  if (several) return (
    <aside aria-label="Inspector" className="tb-editor__panel tb-editor__panel--inspector">
      <h2 className="tb-editor__title">{several.count} selected</h2>
      <p className="tb-hint">{several.picking ? 'Click things on the page to add them or take them out.' : 'Drag one to move them all. Shift + click adds a thing or takes it out.'}</p>
      {several.picking && <div className="tb-editor__actions"><Button size="sm" icon={<Check />} onClick={several.onDone}>Done</Button></div>}
      {arrange}
      {several.count > 0 && <div className="tb-editor__foot">
        <Button size="sm" variant="ghost" icon={<Trash2 />} className="tb-editor__delete" onClick={onDelete}>Delete {several.count === 1 ? 'it' : `all ${several.count}`}</Button>
      </div>}
    </aside>
  )
  return (
    <aside aria-label="Inspector" className="tb-editor__panel tb-editor__panel--inspector">
      <h2 className="tb-editor__title">{el ? label(el) : 'Nothing selected'}</h2>
      {!el || !selection
        ? <>
            <div className="tb-editor__empty">
              <MousePointerClick aria-hidden="true" className="tb-editor__empty-icon" />
              <p className="tb-hint">Click an element on the page to edit it. Double-click text to type in place.</p>
              {onPickSeveral && <Button size="sm" icon={<ListChecks />} onClick={onPickSeveral} title="Or Shift + click them, or draw a box round them on empty paper">Select several</Button>}
              {onPaste && <Button size="sm" icon={<ClipboardPaste />} title="Ctrl/Cmd+V" onClick={onPaste}>Paste</Button>}
            </div>
            {page && <PagePanel page={page} pageNumber={pageNumber} items={items} onChoosePaperPhoto={onChoosePaperPhoto} onOpenBookStyle={onOpenBookStyle} />}
          </>
        : <SelectedFields key={el.id} {...{ el, selection, items, onDelete, onReplacePhoto, onFinishAnswer, onTyping, onLetters, arrange }} />}
    </aside>
  )
}

function SelectedFields({ el, selection, onDelete, onReplacePhoto, onFinishAnswer, onTyping, onLetters, arrange, part, takeFocus }: Omit<InspectorProps, 'selection'> & { el: Element; selection: Selection }) {
  const { book, apply } = useBook()
  // Writing in other letters is laid out anew, measured with them.
  const isWriting = el.type === 'text' && (el.role === 'prompt' || el.role === 'prompt-answer')
  useEffect(() => { if (isWriting) loadFontsToChoose(true) }, [isWriting])
  const letters = (change: (pageId: string) => Op) => (onLetters ? onLetters(el.id, change) : apply(relaid(change(selection.pageId))))
  return (
    <Fields el={el} patch={(p, opts) => { if ('font' in p || 'sizePt' in p) letters((pageId) => updateElement(pageId, el.id, p)); else apply(updateElement(selection.pageId, el.id, p), opts) }} onDelete={onDelete} arrange={arrange} part={part} takeFocus={takeFocus}
      onText={el.type === 'text' && el.role === 'prompt-answer'
        // An answer's text restacks its page (and a blank one removes its block), as typing it in place does.
        ? (text, opts) => (onFinishAnswer ? onFinishAnswer(el.id, text, opts) : apply(finishAnswer(selection.pageId, el.id, text), opts))
        : undefined}
      onRecolour={(name) => apply(recolourDoodle(selection.pageId, el.id, doodleColours(book.theme).find((c) => c.name === name)!.hex))}
      theme={book.theme} lang={langOf(book)} onTyping={isWriting && onTyping ? (key, on) => onTyping(el.id, key, on) : undefined}
      onToggle={(look) => letters((pageId) => toggleTextLook(pageId, el.id, look))}
      onTextLook={(l) => letters((pageId) => setTextLook(pageId, el.id, l))}
      onPieceField={(key, value, opts) => apply(setPieceField(selection.pageId, el.id, key, value), opts)}
      onBackToOnePage={() => apply(unmakePanorama(selection.pageId, el.id))}
      onReplacePhoto={onReplacePhoto} onCrop={(crop) => apply(setCrop(selection.pageId, el.id, crop))}
      look={{
        onFrame: (frame) => apply(setPhotoFrame(selection.pageId, el.id, frame)),
        onFilter: (filter) => apply(setPhotoFilter(selection.pageId, el.id, filter)),
        onBrighten: (on) => apply(setPhotoBrighten(selection.pageId, el.id, on)),
        onAllFrames: (frame) => apply(framesForAll(frame)),
        onAllFilters: (filter) => apply(filtersForAll(filter)),
      }} />
  )
}

const label = (el: Element): string =>
  el.type === 'photo' ? 'Photo' : el.type === 'text' ? 'Text' : el.type === 'sticker' ? 'Sticker' : el.type === 'tape' ? 'Washi tape'
    : el.type === 'piece' ? PIECE_LABEL[el.kind] : el.type === 'doodle' ? 'Doodle' : el.type === 'qr' ? 'QR code' : 'Stamp'

interface FieldsProps {
  el: Element; theme: StyleId; lang: string; onTextLook(l: TextLookPatch): void; onToggle(look: 'bold' | 'italic'): void; onRecolour(name: string): void; patch(p: Partial<Element>, opts?: ApplyOptions): void; onPieceField(key: string, value: string, opts?: ApplyOptions): void; onDelete(): void; onBackToOnePage(): void; onReplacePhoto?(opener: HTMLElement): void; onCrop(crop: Box): void
  look: Omit<PhotoLookProps, 'el'>
  /** Stores edited text in place of patch({ text }). */
  onText?(text: string, opts?: ApplyOptions): void
  onTyping?(key: string, on: boolean): void
  arrange?: ReactNode
  part?: FieldsPart
  takeFocus?: boolean
}

function Fields({ el, theme, lang, onTextLook, onToggle, onRecolour, patch, onPieceField, onDelete, onBackToOnePage, onReplacePhoto, onCrop, look, onText, onTyping, arrange, part, takeFocus }: FieldsProps) {
  const half = isPanoramaHalf(el)
  const [cropping, setCropping] = useState(part === 'crop')
  const text = !part || part === 'text', lookPart = !part || part === 'look'
  /** In a drawer the page shows each letter as it is typed; the panel's fields wait for the end. */
  const live = part === 'text'
  return (
    <div>
      {el.type === 'text' && (
        <>
          {text && <Field label="Text" lang={lang} multiline takeFocus={takeFocus} maxLength={LIMITS.stringChars} value={el.text} onTyping={onTyping} live={live ? (text, opts) => patch({ text }, opts) : undefined}
            onCommit={(text, opts) => (onText ? onText(text, opts) : patch({ text }, opts))} />}
          {lookPart && (
            <>
              <Select<FontId> label="Font" value={el.font} options={(Object.keys(FONT_LABEL) as FontId[]).map((f) => [f, FONT_LABEL[f]])} onChange={(font) => patch({ font })} optionStyle={(f) => ({ fontFamily: FONT_STACK[f] })} />
              <Field label="Size (pt)" type="number" min={4} max={200} step={1} value={String(el.sizePt)}
                onCommit={(v) => { const n = num(v, 4, 200); if (n !== null) patch({ sizePt: n }) }} />
              <Field label="Colour" type="color" value={el.color} onCommit={(color) => patch({ color })} />
              <TextStyle el={el} onToggle={onToggle} />
              <Select<NonNullable<TextLookPatch['align']>> label="Align" value={el.justify ? 'justify' : el.align} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['justify', 'Even edges']]} onChange={(align) => onTextLook({ align })} />
            </>
          )}
        </>
      )}
      {el.type === 'photo' && (
        <>
          {lookPart && el.role !== 'crew-face' && <PhotoLook el={el} {...look} hideFrames={half} />}
          {text && el.frame === 'polaroid' && el.role !== 'crew-face' && (
            <Field label="Caption" lang={lang} takeFocus={takeFocus} maxLength={LIMITS.stringChars} value={el.caption ?? ''} live={live ? (caption, opts) => patch({ caption }, opts) : undefined}
              onCommit={(caption, opts) => patch({ caption }, opts)} />
          )}
          {el.role !== 'crew-face' && (!part || (lookPart && half)) && (
            // A crew face is chosen (and cropped) on the Crew screen.
            <div className="tb-editor__actions">
              {!part && onReplacePhoto && <Button size="sm" icon={<Replace />} onClick={(e) => onReplacePhoto(e.currentTarget)}>Replace photo</Button>}
              {!part && <Button size="sm" icon={<Crop />} aria-expanded={cropping} onClick={() => setCropping((c) => !c)}>Adjust crop</Button>}
              {half && <Button size="sm" onClick={onBackToOnePage}>Back to one page</Button>}
            </div>
          )}
          {cropping && el.role !== 'crew-face' && <CropTool key={el.photoId} photoId={el.photoId} crop={el.crop} win={pictureWindow(el)} filter={el.filter} brighten={el.brighten} onCommit={onCrop} />}
        </>
      )}
      {el.type === 'stamp' && (
        <>
          {text && <Field label="Stamp lines (one per line)" lang={lang} multiline takeFocus={takeFocus} maxLength={1000} value={el.lines.join('\n')} live={live ? (v, opts) => patch({ lines: stampLines(v) }, opts) : undefined}
            onCommit={(v, opts) => patch({ lines: stampLines(v) }, opts)} />}
          {lookPart && <Field label="Colour" type="color" value={el.color} onCommit={(color) => patch({ color })} />}
        </>
      )}
      {text && el.type === 'qr' && <QrFields el={el} lang={lang} patch={patch} takeFocus={takeFocus} />}
      {text && el.type === 'piece' && <PieceFields el={el} lang={lang} onField={onPieceField} live={live} onColor={(color) => patch({ color })} />}
      {lookPart && el.type === 'tape' && <Field label="Colour" type="color" value={el.color} onCommit={(color) => patch({ color })} />}
      {lookPart && el.type === 'doodle' && <DoodleColour el={el} theme={theme} onPick={onRecolour} />}
      {lookPart && !half && <Field label="Rotation (°)" type="number" min={-180} max={180} step={0.5} value={String(el.rotation)}
        onCommit={(v) => { const n = num(v, -180, 180); if (n !== null) patch({ rotation: n }) }} />}
      {!part && arrange && <><h3 className="tb-editor__section">Arrange</h3>{arrange}</>}
      {!part && <div className="tb-editor__foot">
        <Button size="sm" variant="ghost" icon={<Trash2 />} className="tb-editor__delete" onClick={onDelete}>Delete element</Button>
      </div>}
    </div>
  )
}

/** Bold and italic, of the whole box. */
function TextStyle({ el, onToggle }: { el: Extract<Element, { type: 'text' }>; onToggle(look: 'bold' | 'italic'): void }) {
  const id = useId(), why = useId()
  const always = el.font === 'amatic'
  return (
    <div className="tb-editor__field">
      <span id={id}>Style</span>
      <div role="group" aria-labelledby={id} className="tb-editor__style">
        <IconButton variant="secondary" label="Bold" title={always ? ALWAYS_BOLD : 'Bold (Ctrl/Cmd+B)'} icon={<Bold />} disabled={always} aria-describedby={always ? why : undefined}
          aria-pressed={!always && !!el.bold} onClick={() => onToggle('bold')} />
        <IconButton variant="secondary" label="Italic" title="Italic (Ctrl/Cmd+I)" icon={<Italic />} aria-pressed={!!el.italic} onClick={() => onToggle('italic')} />
        {always && <span id={why} className="tb-hint">{ALWAYS_BOLD}</span>}
      </div>
    </div>
  )
}

/** A code's Link and Caption: a link that cannot be a code is not saved, and the message shows until it is fixed. */
function QrFields({ el, lang, patch, takeFocus }: { el: QrEl; lang: string; patch(p: Partial<Element>): void; takeFocus?: boolean }) {
  const [bad, setBad] = useState(false)
  const msg = useId()
  return (
    <>
      <Field label="Link" takeFocus={takeFocus} invalid={bad} describedBy={msg} value={el.url} onDraft={(v) => setBad(!cleanQrLink(v))}
        onCommit={(url) => { const p = qrPatch(el, { url }); if (!p) return false; patch(p) }} />
      {bad && <p id={msg} role="alert" className="tb-hint">{QR_LINK_MESSAGE}</p>}
      <Field label="Caption" lang={lang} maxLength={QR_CAPTION_MAX} value={el.caption ?? ''}
        onCommit={(caption) => { const p = qrPatch(el, { caption }); if (p) patch(p) }} />
    </>
  )
}

/** The swatch is checked only when every stroke has that colour. */
function DoodleColour({ el, theme, onPick }: { el: DoodleEl; theme: StyleId; onPick(name: string): void }) {
  const all = doodleColours(theme)
  const first = el.strokes[0]?.color
  const same = first !== undefined && el.strokes.every((s) => s.color === first)
  const current = same ? all.find((c) => c.hex === first)?.name ?? null : null
  return <SwatchGroup label="Colour" options={doodleSwatches(theme)} value={current} onSelect={onPick} className="tb-doodle__colours" />
}
