// The editor's bar on phones and tablets. Each button opens a drawer (see CompactDrawers), Style the Book style panel.
import { BookOpen, ChevronLeft, ChevronRight, Ellipsis, Palette, Plus, Sticker } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { IconButton } from '../kit'
import type { EditorActions, EditorView } from './actions'

/** The drawers: the bar's, then those about the selected element. One is open at a time. */
export type DrawerId = 'add' | 'stickers' | 'page' | 'more' | 'text' | 'look' | 'crop' | 'arrange'
export const isAboutElement = (d: DrawerId | null): boolean => d === 'text' || d === 'look' || d === 'crop' || d === 'arrange'

/** Previous, which page, next. */
export function PageTurner({ actions, view }: { actions: EditorActions; view: EditorView }) {
  const one = view.show === 'one'
  return (
    <div role="group" aria-label="Turn pages" className="tb-turner">
      <IconButton size="sm" label={one ? 'Previous page' : 'Previous spread'} icon={<ChevronLeft />} onClick={() => actions.go(-1)} disabled={!view.canGoBack} />
      <span data-testid="spread-label" role="status" className="tb-editor__spread">{view.label} {view.place && <span className="tb-muted">· {view.place[0]}/{view.place[1]}</span>}</span>
      <IconButton size="sm" label={one ? 'Next page' : 'Next spread'} icon={<ChevronRight />} onClick={() => actions.go(1)} disabled={!view.canGoOn} />
    </div>
  )
}

export interface BarButtonProps {
  icon: ReactNode
  label: string
  /** The accessible name, where the label is short for it. */
  name?: string
  expanded?: boolean
  /** For a button that is on or off. */
  pressed?: boolean
  danger?: boolean
  onClick(button: HTMLButtonElement): void
}

/** An icon over its word. */
export const BarButton = ({ icon, label, name, expanded, pressed, danger, onClick }: BarButtonProps) => (
  <button type="button" className={danger ? 'tb-bar__btn tb-bar__btn--danger' : 'tb-bar__btn'} aria-label={name} aria-expanded={expanded} aria-pressed={pressed} onClick={(e) => onClick(e.currentTarget)}>
    {icon}<span>{label}</span>
  </button>
)

interface Props {
  actions: EditorActions
  open: DrawerId | null
  /** A press on a drawer's button; the button gets the focus back when the drawer closes. */
  onOpen(d: DrawerId, button: HTMLButtonElement): void
  /** Set when the bar this one replaces had the focus: its first button takes it. */
  takeFocus: RefObject<boolean>
  children?: ReactNode
}

export function CompactBar({ actions, open, onOpen, takeFocus, children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!takeFocus.current) return
    takeFocus.current = false
    box.current?.querySelector<HTMLElement>('.tb-bar__btn')?.focus()
  }, [takeFocus])
  const drawer = (d: DrawerId, label: string, icon: ReactNode) =>
    <BarButton icon={icon} label={label} expanded={open === d} onClick={(b) => onOpen(d, b)} />
  return (
    <div ref={box} role="toolbar" aria-label="Editor" className="tb-bar">
      {children}
      {drawer('add', 'Add', <Plus />)}
      {drawer('stickers', 'Stickers', <Sticker />)}
      {drawer('page', 'Page', <BookOpen />)}
      <BarButton icon={<Palette />} label="Style" name="Book style" onClick={actions.bookStyle} />
      {drawer('more', 'More', <Ellipsis />)}
    </div>
  )
}
