// The Inspector's draft-holding text field: it commits on blur, Enter (Ctrl/Cmd+Enter in a textarea) and unmount,
// not per keystroke, so each edit is one undo step.
import { useEffect, useRef, useState } from 'react'
import { cx } from '../kit'

export interface FieldProps {
  label: string
  value: string
  onCommit(v: string): void
  multiline?: boolean
  type?: 'text' | 'number' | 'color'
  min?: number
  max?: number
  step?: number
  maxLength?: number
  /** Extra class on the label, e.g. tb-editor__field--short for a short value. */
  className?: string
}

/** A draft-holding input: commits on blur, Enter (Ctrl/Cmd+Enter in a textarea) and unmount. */
export function Field({ label, value, onCommit, multiline, type = 'text', min, max, step, maxLength, className }: FieldProps) {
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
    <label className={cx('tb-editor__field', className)}>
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
