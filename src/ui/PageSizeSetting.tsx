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

export function PageSizeSetting({ trim, onChange }: { trim: Book['trim']; onChange(t: Book['trim']): void }) {
  const value = selected(trim)
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', margin: '6px 0' }}>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        Page size
        <select value={value} onChange={(e) => {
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
          <MmField label="Width (mm)" value={trim.w} onCommit={(w) => onChange({ w, h: trim.h, preset: CUSTOM })} />
          <MmField label="Height (mm)" value={trim.h} onCommit={(h) => onChange({ w: trim.w, h, preset: CUSTOM })} />
        </>
      )}
      <span style={{ fontSize: 13, opacity: 0.7 }}>{+trim.w.toFixed(1)} × {+trim.h.toFixed(1)} mm trim</span>
    </div>
  )
}

function MmField({ label, value, onCommit }: { label: string; value: number; onCommit(v: number): void }) {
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
    <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      {label}
      <input type="number" min={MIN_TRIM_MM} max={MAX_TRIM_MM} step={0.1} value={text} aria-invalid={bad} style={{ width: 80 }}
        onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
      {bad && <span role="alert" style={{ color: '#b3261e', fontSize: 13 }}>Use a size between {MIN_TRIM_MM} and {MAX_TRIM_MM} mm</span>}
    </label>
  )
}
