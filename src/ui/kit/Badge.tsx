import type { ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'danger'

/** A small pill for counts and states. */
export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children?: ReactNode }) {
  return <span className={`tb-badge tb-badge--${tone}`}>{children}</span>
}
