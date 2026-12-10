import { useId, type ReactNode } from 'react'
import { cx } from './cx'

export interface CardProps { title?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }

/** A surface with a hairline border and a soft shadow. With a title it is a labelled region. */
export function Card({ title, actions, children, className }: CardProps) {
  const id = useId()
  const hasTitle = title != null && title !== false
  return (
    <section className={cx('tb-card', className)} aria-labelledby={hasTitle ? id : undefined}>
      {(hasTitle || actions != null) && (
        <header className="tb-card__head">
          {hasTitle && <h2 id={id} className="tb-card__title">{title}</h2>}
          {actions != null && <div className="tb-card__actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}
