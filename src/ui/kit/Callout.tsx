import type { AriaRole, ReactNode } from 'react'
import { CircleAlert, Info, TriangleAlert } from 'lucide-react'

export type CalloutTone = 'info' | 'warning' | 'error'

const ICON = { info: Info, warning: TriangleAlert, error: CircleAlert } as const

/** An inline message box. Errors are announced (`role="alert"`) unless a role is passed. */
export function Callout({ tone, children, role }: { tone: CalloutTone; children?: ReactNode; role?: AriaRole }) {
  const Icon = ICON[tone]
  return (
    <div className={`tb-callout tb-callout--${tone}`} role={role ?? (tone === 'error' ? 'alert' : undefined)}>
      <span className="tb-callout__icon" aria-hidden="true"><Icon /></span>
      <div className="tb-callout__body">{children}</div>
    </div>
  )
}
