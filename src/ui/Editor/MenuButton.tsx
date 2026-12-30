// A toolbar menu button (ARIA menu button pattern), shared by Add piece and Special page. Enter, Space, a click or
// Arrow Down opens it with the first item focused (Arrow Up: the last); arrows (wrapping), Home and End move, Enter or
// Space chooses, Escape closes (only the menu, even inside a dialog). Focus goes back to the button. Keys pressed in the menu stay there, so they never
// nudge or deselect the selected element. A disabled item keeps its place in the arrow order and shows its reason
// under the label, but choosing it does nothing and the menu stays open.
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Button } from '../kit'

export interface MenuItem<K extends string> {
  key: K
  label: string
  /** Why the item cannot be chosen now (shown under its label), or null/undefined when it can. */
  disabled?: string | null
  /** A note shown under the label while the item can be chosen. */
  hint?: string | null
  /** The step this item stands for is the one shown now. */
  current?: boolean
}

interface Props<K extends string> {
  label: string
  icon: ReactNode
  items: readonly MenuItem<K>[]
  title?: string
  /** The whole menu cannot be opened (the button is disabled; `title` can say why). */
  disabled?: boolean
  onOpen?(): void
  onChoose(key: K): void
  /** Set to the menu's button, e.g. so a dialog opened from the menu can give focus back to it. */
  buttonRef?: RefObject<HTMLButtonElement | null>
  /** On opening, scroll the whole list into view (for a menu near the bottom of a scrolling panel). */
  revealOnOpen?: boolean
  /** The button's accessible name, where its label alone would not say enough. */
  ariaLabel?: string
  /** Shows the icon only; `ariaLabel` or the label is still its name. */
  hideLabel?: boolean
  /** Lines the list up with the button's far edge, for a button at the end of a row. */
  alignEnd?: boolean
  /** Words above the items, which cannot be chosen. */
  head?: ReactNode
}

export function MenuButton<K extends string>({ label, icon, items, title, disabled, onOpen, onChoose, buttonRef, revealOnOpen, ariaLabel, hideLabel, alignEnd, head }: Props<K>) {
  const [open, setOpen] = useState<number | null>(null) // the item to focus on opening
  const own = useRef<HTMLButtonElement>(null)
  const button = buttonRef ?? own
  const refs = useRef<(HTMLDivElement | null)[]>([])
  const menuId = useId(), buttonId = useId(), headId = useId()

  useEffect(() => {
    if (open === null) return
    refs.current[open]?.focus()
    if (revealOnOpen) document.getElementById(menuId)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, revealOnOpen, menuId])
  useEffect(() => {
    if (open === null) return
    const away = (e: PointerEvent) => {
      const t = e.target as Node
      if (!button.current?.contains(t) && !document.getElementById(menuId)?.contains(t)) setOpen(null)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open, menuId])

  const show = (at: number) => { onOpen?.(); setOpen(at) }
  const close = () => { setOpen(null); button.current?.focus() }
  const choose = (item: MenuItem<K>) => {
    if (item.disabled) return
    close(); onChoose(item.key)
  }

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>, i: number) => {
    e.stopPropagation()
    const n = items.length
    const to = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null
    if (to !== null) { e.preventDefault(); refs.current[to]?.focus() }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(items[i]) }
    else if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'Tab') setOpen(null)
  }

  return (
    <div className="tb-menu">
      <Button ref={button} id={buttonId} size="sm" variant="ghost" icon={icon} title={title} disabled={disabled} aria-label={ariaLabel ?? (hideLabel ? label : undefined)}
        aria-haspopup="menu" aria-expanded={open !== null} aria-controls={open !== null ? menuId : undefined}
        onClick={() => (open === null ? show(0) : setOpen(null))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); show(e.key === 'ArrowDown' ? 0 : items.length - 1) }
        }}>{hideLabel ? null : label}</Button>
      {open !== null && (
        <div id={menuId} role="menu" aria-labelledby={buttonId} aria-describedby={head ? headId : undefined} className={alignEnd ? 'tb-menu__list tb-menu__list--end' : 'tb-menu__list'} data-own-escape="">
          {head && <div id={headId} role="presentation" className="tb-menu__head">{head}</div>}
          {items.map((item, i) => (
            <MenuEntry key={item.key} item={item} setRef={(el) => { refs.current[i] = el }}
              onClick={() => choose(item)} onKeyDown={(e) => onMenuKey(e, i)} />
          ))}
        </div>
      )}
    </div>
  )
}

function MenuEntry<K extends string>({ item, setRef, onClick, onKeyDown }: {
  item: MenuItem<K>; setRef(el: HTMLDivElement | null): void; onClick(): void; onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>): void
}) {
  const reasonId = useId()
  const off = !!item.disabled
  const note = item.disabled || item.hint
  return (
    <div role="menuitem" tabIndex={-1} ref={setRef} onClick={onClick} onKeyDown={onKeyDown}
      className={off ? 'tb-menu__item tb-menu__item--disabled' : 'tb-menu__item'}
      {...(off ? { 'aria-disabled': true } : {})}
      {...(item.current ? { 'aria-current': 'step' as const } : {})}
      {...(note ? { 'aria-label': item.label, 'aria-describedby': reasonId } : {})}>
      {note ? <><span>{item.label}</span><span id={reasonId} className="tb-menu__reason">{note}</span></> : item.label}
    </div>
  )
}
