// The Inspector's draft-holding text field: it commits on blur, Enter (Ctrl/Cmd+Enter in a textarea) and unmount,
// not per keystroke, so each edit is one undo step. A `live` field also shows each keystroke in the book, all of them one step.
import { useEffect, useId, useRef, useState } from 'react'
import type { ApplyOptions } from '../../core/ops'
import { cx } from '../kit'

export interface FieldProps {
  label: string
  value: string
  /** Return false to refuse the value: on blur the field then shows the saved value again. In a live field `opts` joins it to the keystrokes before it. */
  onCommit(v: string, opts?: ApplyOptions): void | false
  /** Applies a keystroke, with the options that make one undo step of all until the field is left. */
  live?(v: string, opts: ApplyOptions): void
  /** Takes the focus when it appears. */
  takeFocus?: boolean
  /** Called with every draft, and with the saved value when a refused draft is dropped. */
  onDraft?(v: string): void
  multiline?: boolean
  type?: 'text' | 'number' | 'color'
  min?: number
  max?: number
  step?: number
  maxLength?: number
  /** The language of the words, where they are the book's: the browser then checks their spelling in it. */
  lang?: string
  /** Marks the input invalid and tied to the element (by id) that explains why. */
  invalid?: boolean
  describedBy?: string
  /** Extra class on the label, e.g. tb-editor__field--short for a short value. */
  className?: string
}

/** A draft-holding input: commits on blur, Enter (Ctrl/Cmd+Enter in a textarea) and unmount. */
export function Field({ label, value, onCommit, live, takeFocus, multiline, type = 'text', min, max, step, maxLength, className, onDraft, lang, invalid, describedBy }: FieldProps) {
  const id = useId()
  const [draft, setDraft] = useState(value)
  const focused = useRef(false)
  const refused = useRef(false) // a commit was refused (Enter): the saved value comes back on blur
  const pending = useRef<{ v: string; commit: (v: string) => void | false } | null>(null)
  const visit = useRef(0)
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  useEffect(() => { if (takeFocus) input.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!focused.current) setDraft(value) }, [value]) // undo/redo from elsewhere
  useEffect(() => () => { const p = pending.current; if (p) p.commit(p.v) }, [])
  const change = (v: string) => { refused.current = false; setDraft(v); onDraft?.(v); 
    if (!live) { pending.current = v !== value ? { v, commit: onCommit } : null; return }
    const opts = { mergeKey: `typing:${id}:${visit.current}`, gesture: true }
    pending.current = { v, commit: (last) => onCommit(last, opts) }
    live(v, opts)
  }
  const commit = (blur = false) => {
    const p = pending.current
    pending.current = null
    if (p && p.commit(p.v) === false) refused.current = true
    if (blur && refused.current) { refused.current = false; setDraft(value); onDraft?.(value) }
  }
  const common = {
    ref: input,
    'aria-label': label, value: draft, maxLength, lang,
    'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? describedBy : undefined,
    onFocus: () => { focused.current = true; visit.current++ },
    onBlur: () => { focused.current = false; commit(true) },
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
