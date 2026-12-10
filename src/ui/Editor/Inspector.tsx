// Properties of the selected element. Typed fields commit on blur / Enter (not per keystroke),
// so each edit is one undo step.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Box, Element, FontId } from '../../core/model'
import { setCrop, updateElement } from '../../core/ops'
import { pictureWindow } from '../../core/style'
import { LIMITS } from '../../core/serialize'
import { FONT_LABEL } from '../render/fonts'
import { useBook } from '../useBook'
import { CropTool } from './CropTool'
import type { Selection } from './SpreadView'

const row: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 10, fontSize: 13 }
const inputCss: CSSProperties = { font: '14px system-ui, sans-serif', padding: '3px 5px', boxSizing: 'border-box', width: '100%' }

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
    <label style={row}>
      <span>{label}</span>
      {multiline
        ? <textarea {...common} rows={3} style={inputCss} onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit() } }} />
        : <input {...common} type={type} min={min} max={max} step={step} style={type === 'color' ? { ...inputCss, height: 28 } : inputCss}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } }} />}
    </label>
  )
}

function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange(v: T): void }) {
  return (
    <label style={row}>
      <span>{label}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} style={inputCss}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  )
}

const num = (s: string, lo: number, hi: number): number | null => {
  const n = Number(s)
  return s.trim() !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null
}

export function Inspector({ selection, onDelete, onReplacePhoto }: { selection: Selection | null; onDelete(): void; onReplacePhoto?(): void }) {
  const { book, apply } = useBook()
  const el = selection ? book.pages.find((p) => p.id === selection.pageId)?.elements.find((e) => e.id === selection.elId) : undefined

  return (
    <aside aria-label="Inspector" style={{ width: 240, flex: 'none', overflowY: 'auto', textAlign: 'left', padding: '8px 12px', borderLeft: '1px solid var(--border)' }}>
      <h2 style={{ fontSize: 16, margin: '4px 0 10px' }}>{el ? label(el) : 'Nothing selected'}</h2>
      {!el || !selection
        ? <p style={{ fontSize: 13 }}>Click an element on the page to edit it. Double-click text to type in place.</p>
        : <Fields key={el.id} el={el} patch={(p) => apply(updateElement(selection.pageId, el.id, p))} onDelete={onDelete}
            onReplacePhoto={onReplacePhoto} onCrop={(crop) => apply(setCrop(selection.pageId, el.id, crop))} />}
    </aside>
  )
}

const label = (el: Element): string =>
  el.type === 'photo' ? 'Photo' : el.type === 'text' ? 'Text' : el.type === 'sticker' ? 'Sticker' : el.type === 'tape' ? 'Washi tape' : 'Stamp'

interface FieldsProps { el: Element; patch(p: Partial<Element>): void; onDelete(): void; onReplacePhoto?(): void; onCrop(crop: Box): void }

function Fields({ el, patch, onDelete, onReplacePhoto, onCrop }: FieldsProps) {
  const [cropping, setCropping] = useState(false)
  return (
    <div>
      {el.type === 'text' && (
        <>
          <Field label="Text" multiline maxLength={LIMITS.stringChars} value={el.text} onCommit={(text) => patch({ text })} />
          <Select<FontId> label="Font" value={el.font} options={(Object.keys(FONT_LABEL) as FontId[]).map((f) => [f, FONT_LABEL[f]])} onChange={(font) => patch({ font })} />
          <Field label="Size (pt)" type="number" min={4} max={200} step={1} value={String(el.sizePt)}
            onCommit={(v) => { const n = num(v, 4, 200); if (n !== null) patch({ sizePt: n }) }} />
          <Field label="Colour" type="color" value={el.color} onCommit={(color) => patch({ color })} />
          <Select<'left' | 'center' | 'right'> label="Align" value={el.align} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={(align) => patch({ align })} />
        </>
      )}
      {el.type === 'photo' && (
        <>
          {el.role !== 'crew-face' && (
            <Select<'none' | 'polaroid'> label="Frame" value={el.frame} options={[['polaroid', 'Polaroid'], ['none', 'None']]} onChange={(frame) => patch({ frame })} />
          )}
          {el.frame === 'polaroid' && el.role !== 'crew-face' && (
            <Field label="Caption" maxLength={LIMITS.stringChars} value={el.caption ?? ''} onCommit={(caption) => patch({ caption })} />
          )}
          {el.role !== 'crew-face' && (
            // A crew face is chosen (and cropped) on the Crew screen.
            <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
              {onReplacePhoto && <button type="button" onClick={onReplacePhoto}>Replace photo</button>}
              <button type="button" aria-expanded={cropping} onClick={() => setCropping((c) => !c)}>Adjust crop</button>
            </div>
          )}
          {cropping && el.role !== 'crew-face' && <CropTool key={el.photoId} photoId={el.photoId} crop={el.crop} win={pictureWindow(el)} onCommit={onCrop} />}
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
      <button type="button" onClick={onDelete} style={{ marginTop: 6 }}>Delete element</button>
    </div>
  )
}
