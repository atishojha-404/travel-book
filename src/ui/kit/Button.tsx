import type { ComponentProps, ReactNode } from 'react'
import { cx } from './cx'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

export type ButtonProps = ComponentProps<'button'> & { variant?: ButtonVariant; icon?: ReactNode; size?: ButtonSize }

/** A themed `<button>`; `type="button"` unless a type is passed, so it never submits a form by accident. */
export function Button({ variant = 'secondary', size = 'md', icon, type = 'button', className, children, ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx('tb-btn', `tb-btn--${variant}`, `tb-btn--${size}`, className)} {...rest}>
      {icon != null && <span className="tb-btn__icon" aria-hidden="true">{icon}</span>}
      {children}
    </button>
  )
}

export type IconButtonProps = Omit<ComponentProps<'button'>, 'children'> & {
  label: string
  icon: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
}

/** An icon-only button. The label is its accessible name and its tooltip. */
export function IconButton({ label, icon, variant = 'ghost', className, ...rest }: IconButtonProps) {
  return <Button {...rest} variant={variant} icon={icon} aria-label={label} title={rest.title ?? label} className={cx('tb-iconbtn', className)} />
}
