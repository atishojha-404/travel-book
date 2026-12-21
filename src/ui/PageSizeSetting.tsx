// Page size select (the presets plus custom width x height in mm), used in the Pick screen's book settings.
import { useEffect, useState } from 'react'
import type { Book } from '../core/model'
import { MAX_TRIM_MM, MIN_TRIM_MM, PAGE_PRESETS } from '../core/units'

export { MAX_TRIM_MM, MIN_TRIM_MM }

const CUSTOM = 'custom'

/** The select value for a trim: its preset when the dimensions still match it, else custom. */
function selected(trim: Book['trim']): string {
  const p = PAGE_PRESETS[trim.preset]
  return p && Math.abs(p.w - trim.w) < 0.01 && Math.abs(p.h - trim.h) < 0.01 ? trim.preset : CUSTOM
}

/** How the setting names a page size: its preset's label, else the custom size in mm. */
export function pageSizeLabel(trim: Book['trim']): string {
  const v = selected(trim)
  return v === CUSTOM ? `${+trim.w.toFixed(1)} × ${+trim.h.toFixed(1)} mm` : PAGE_PRESETS[v].label
}

export function PageSizeSetting({ trim, onChange, disabled }: { trim: Book['trim']; onChange(t: Book['trim']): void; disabled?: boolean }) {
  const value = selected(trim)
  return (
    <div className="tb-row tb-pick__setting">
      <label className="tb-pick__field">
        Page size
        <select className="tb-select" value={value} disabled={disabled} onChange={(e) => {
          const v = e.target.value
          if (v === CUSTOM) onChange({ w: trim.w, h: trim.h, preset: CUSTOM })
          else onChange({ w: PAGE_PRESETS[v].w, h: PAGE_PRESETS[v].h, preset: v })
        }}>
          {Object.entries(PAGE_PRESETS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
          <option value={CUSTOM}>Custom…</option>
        </select>
      </label>
      {value === CUSTOM && (
        <>
          <MmField label="Width (mm)" disabled={disabled} value={trim.w} onCommit={(w) => onChange({ w, h: trim.h, preset: CUSTOM })} />
          <MmField label="Height (mm)" disabled={disabled} value={trim.h} onCommit={(h) => onChange({ w: trim.w, h, preset: CUSTOM })} />
        </>
      )}
      <span className="tb-hint">{+trim.w.toFixed(1)} × {+trim.h.toFixed(1)} mm trim</span>
    </div>
  )
}

function MmField({ label, value, onCommit, disabled }: { label: string; value: number; onCommit(v: number): void; disabled?: boolean }) {
  const [text, setText] = useState(String(+value.toFixed(2)))
  const [bad, setBad] = useState(false)
  useEffect(() => { setText(String(+value.toFixed(2))); setBad(false) }, [value])
  function commit() {
    const n = Number(text)
    if (!text.trim() || !Number.isFinite(n) || n < MIN_TRIM_MM || n > MAX_TRIM_MM) { setBad(true); return }
    setBad(false)
    if (n !== value) onCommit(n)
  }
  return (
    <label className="tb-pick__field">
      {label}
      <input className="tb-input tb-pick__num" type="number" min={MIN_TRIM_MM} max={MAX_TRIM_MM} step={0.1} value={text} aria-invalid={bad} disabled={disabled}
        onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
      {bad && <span role="alert" className="tb-pick__error">Use a size between {MIN_TRIM_MM} and {MAX_TRIM_MM} mm</span>}
    </label>
  )
}
