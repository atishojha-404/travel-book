export interface ProgressBarProps {
  /** 0..100; null means indeterminate (no aria-valuenow). */
  value: number | null
  label: string
  valueText?: string
  size?: 'sm' | 'md'
}

/** An accessible progress bar; values are clamped to 0..100 and announced as whole numbers. */
export function ProgressBar({ value, label, valueText, size = 'md' }: ProgressBarProps) {
  const pct = value == null || Number.isNaN(value) ? null : Math.min(100, Math.max(0, value))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct == null ? undefined : Math.round(pct)}
      aria-valuetext={valueText}
      className={`tb-progress tb-progress--${size}${pct == null ? ' tb-progress--indeterminate' : ''}`}
    >
      <div className="tb-progress__fill" style={pct == null ? undefined : { width: `${pct}%` }} />
    </div>
  )
}
