// Properties of the selected element. Typed fields commit on blur / Enter (not per keystroke),
// so each edit is one undo step.
import { Crop, MousePointerClick, Replace, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Box, Element, FontId, Page } from '../../core/model'
import { setAllPhotoFilters, setAllPhotoFrames, setCrop, setPhotoFilter, setPhotoFrame, updateElement } from '../../core/ops'
import { pictureWindow } from '../../core/style'
import { LIMITS } from '../../core/serialize'
import { FONT_LABEL, FONT_STACK } from '../render/fonts'
import { Button, cx } from '../kit'
import { useBook } from '../useBook'
import { CropTool } from './CropTool'
import { PagePaper } from './PagePaper'
import { PhotoLook, type PhotoLookProps } from './PhotoLook'
import type { Selection } from './SpreadView'

interface FieldProps {
  label: string
  value: string
  onCommit(v: string): void
  multiline?: boolean
  type?: 'text' | 'number' | 'color'
  min?: number
  max?: number
  step?: number
  maxLength?: number
}

/** A draft-holding input: commits on blur, Enter (Ctrl/Cmd+Enter in a textarea) and unmount. */
function Field({ label, value, onCommit, multiline, type = 'text', min, max, step, maxLength }: FieldProps) {
  const [draft, setDraft] = useState(value)
  const focused = useRef(false)
  const pending = useRef<{ v: string; commit: (v: string) => void } | null>(null)
  useEffect(() => { if (!focused.current) setDraft(value) }, [value]) // undo/redo from elsewhere
  useEffect(() => () => { const p = pending.current; if (p) p.commit(p.v) }, [])
  const change = (v: string) => { setDraft(v); pending.current = v !== value ? { v, commit: onCommit } : null }
  const commit = () => { const p = pending.current; pending.current = null; if (p) p.commit(p.v) }
  const common = {
    'aria-label': label, value: draft, maxLength,
    onFocus: () => { focused.current = true },
    onBlur: () => { focused.current = false; commit() },
  }
  return (
    <label className="tb-editor__field">
      <span>{label}</span>
      {multiline
        ? <textarea {...common} rows={3} className="tb-input" onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit() } }} />
        : <input {...common} type={type} min={min} max={max} step={step} className={cx('tb-input', type === 'color' && 'tb-editor__colour')}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } }} />}
    </label>
  )
}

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

const num = (s: string, lo: number, hi: number): number | null => {
  const n = Number(s)
  return s.trim() !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null
}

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
}

export function Inspector({ selection, onDelete, onReplacePhoto, page, pageNumber, onChoosePaperPhoto, onOpenBookStyle }: InspectorProps) {
  const { book, apply } = useBook()
  const el = selection ? book.pages.find((p) => p.id === selection.pageId)?.elements.find((e) => e.id === selection.elId) : undefined

  return (
    <aside aria-label="Inspector" className="tb-editor__panel tb-editor__panel--inspector">
      <h2 className="tb-editor__title">{el ? label(el) : 'Nothing selected'}</h2>
      {!el || !selection
        ? <>
            <div className="tb-editor__empty">
              <MousePointerClick aria-hidden="true" className="tb-editor__empty-icon" />
              <p className="tb-hint">Click an element on the page to edit it. Double-click text to type in place.</p>
            </div>
            {page && <PagePaper key={page.id} page={page} pageNumber={pageNumber ?? book.pages.indexOf(page) + 1}
              onChoosePhoto={onChoosePaperPhoto} onOpenBookStyle={onOpenBookStyle} />}
          </>
        : <Fields key={el.id} el={el} patch={(p) => apply(updateElement(selection.pageId, el.id, p))} onDelete={onDelete}
            onReplacePhoto={onReplacePhoto} onCrop={(crop) => apply(setCrop(selection.pageId, el.id, crop))}
            look={{
              onFrame: (frame) => apply(setPhotoFrame(selection.pageId, el.id, frame)),
              onFilter: (filter) => apply(setPhotoFilter(selection.pageId, el.id, filter)),
              onAllFrames: (frame) => apply(setAllPhotoFrames(frame)),
              onAllFilters: (filter) => apply(setAllPhotoFilters(filter)),
            }} />}
    </aside>
  )
}

const label = (el: Element): string =>
  el.type === 'photo' ? 'Photo' : el.type === 'text' ? 'Text' : el.type === 'sticker' ? 'Sticker' : el.type === 'tape' ? 'Washi tape' : 'Stamp'

interface FieldsProps {
  el: Element; patch(p: Partial<Element>): void; onDelete(): void; onReplacePhoto?(opener: HTMLElement): void; onCrop(crop: Box): void
  look: Omit<PhotoLookProps, 'el'>
}

function Fields({ el, patch, onDelete, onReplacePhoto, onCrop, look }: FieldsProps) {
  const [cropping, setCropping] = useState(false)
  return (
    <div>
      {el.type === 'text' && (
        <>
          <Field label="Text" multiline maxLength={LIMITS.stringChars} value={el.text} onCommit={(text) => patch({ text })} />
          <Select<FontId> label="Font" value={el.font} options={(Object.keys(FONT_LABEL) as FontId[]).map((f) => [f, FONT_LABEL[f]])} onChange={(font) => patch({ font })} optionStyle={(f) => ({ fontFamily: FONT_STACK[f] })} />
          <Field label="Size (pt)" type="number" min={4} max={200} step={1} value={String(el.sizePt)}
            onCommit={(v) => { const n = num(v, 4, 200); if (n !== null) patch({ sizePt: n }) }} />
          <Field label="Colour" type="color" value={el.color} onCommit={(color) => patch({ color })} />
          <Select<'left' | 'center' | 'right'> label="Align" value={el.align} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={(align) => patch({ align })} />
        </>
      )}
      {el.type === 'photo' && (
        <>
          {el.role !== 'crew-face' && <PhotoLook el={el} {...look} />}
          {el.frame === 'polaroid' && el.role !== 'crew-face' && (
            <Field label="Caption" maxLength={LIMITS.stringChars} value={el.caption ?? ''} onCommit={(caption) => patch({ caption })} />
          )}
          {el.role !== 'crew-face' && (
            // A crew face is chosen (and cropped) on the Crew screen.
            <div className="tb-editor__actions">
              {onReplacePhoto && <Button size="sm" icon={<Replace />} onClick={(e) => onReplacePhoto(e.currentTarget)}>Replace photo</Button>}
              <Button size="sm" icon={<Crop />} aria-expanded={cropping} onClick={() => setCropping((c) => !c)}>Adjust crop</Button>
            </div>
          )}
          {cropping && el.role !== 'crew-face' && <CropTool key={el.photoId} photoId={el.photoId} crop={el.crop} win={pictureWindow(el)} filter={el.filter} onCommit={onCrop} />}
        </>
      )}
      {el.type === 'stamp' && (
        <>
          <Field label="Stamp lines (one per line)" multiline maxLength={1000} value={el.lines.join('\n')}
            onCommit={(v) => patch({ lines: v.split('\n').map((l) => l.trim()).filter(Boolean) })} />
          <Field label="Colour" type="color" value={el.color} onCommit={(color) => patch({ color })} />
        </>
      )}
      {el.type === 'tape' && <Field label="Colour" type="color" value={el.color} onCommit={(color) => patch({ color })} />}
      <Field label="Rotation (°)" type="number" min={-180} max={180} step={0.5} value={String(el.rotation)}
        onCommit={(v) => { const n = num(v, -180, 180); if (n !== null) patch({ rotation: n }) }} />
      <div className="tb-editor__foot">
        <Button size="sm" variant="ghost" icon={<Trash2 />} className="tb-editor__delete" onClick={onDelete}>Delete element</Button>
      </div>
    </div>
  )
}
