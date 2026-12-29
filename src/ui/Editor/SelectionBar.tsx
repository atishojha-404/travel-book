// The bar about the selected element on phones and tablets, in place of the editor's bar while something is selected.
import { Check, Crop, Layers, PencilLine, Proportions, Replace, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { Element } from '../../core/model'
import { isPanoramaHalf } from '../../core/layout/panorama'
import { useTouch } from '../touch'
import { BarButton, type DrawerId } from './CompactBar'
import { MoreBelow } from './MoreBelow'

export type SelectionAction = 'text' | 'replace' | 'look' | 'crop' | 'delete'

/** What the words of an element are called on its button; null when it has none to change. */
export function textLabel(el: Element): string | null {
  switch (el.type) {
    case 'text': case 'stamp': return 'Edit text'
    case 'photo': return el.frame === 'polaroid' && el.role !== 'crew-face' ? 'Caption' : null
    case 'qr': return 'Edit link'
    case 'piece': return 'Edit details'
    default: return null
  }
}

export function selectionActions(el: Element): SelectionAction[] {
  const photo = el.type === 'photo' && el.role !== 'crew-face' // a crew face is chosen on the Crew screen
  return [...(textLabel(el) ? ['text' as const] : []), ...(photo ? ['replace' as const] : []), 'look', ...(photo ? ['crop' as const] : []), 'delete']
}

/** Whether it can be stretched: text is made wider to change its lines, and pieces, doodles and codes always keep their shape. */
export const canKeepShape = (el: Element): boolean =>
  (el.type === 'photo' && !isPanoramaHalf(el)) || el.type === 'sticker' || el.type === 'tape' || el.type === 'stamp'

interface Props {
  el: Element
  open: DrawerId | null
  onOpen(d: DrawerId, button: HTMLButtonElement): void
  onReplace(opener: HTMLElement): void
  /** By finger, whether resizing keeps the shape. */
  keepShape: boolean
  onKeepShape(on: boolean): void
  onDelete(): void
  onDone(): void
  /** Told that the focus was here when this bar went, so that the one after it takes it. */
  takeFocus: RefObject<boolean>
  children?: ReactNode
}

export function SelectionBar({ el, open, onOpen, onReplace, keepShape, onKeepShape, onDelete, onDone, takeFocus, children }: Props) {
  const touch = useTouch()
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = box.current
    // What was pressed to add the element is gone.
    if (document.activeElement === document.body) bar?.querySelector<HTMLElement>('.tb-bar__btn')?.focus()
    return () => { if (bar?.contains(document.activeElement)) takeFocus.current = true }
  }, [takeFocus])
  const can = new Set(selectionActions(el))
  return (
    <div ref={box} role="toolbar" aria-label="Selected" className="tb-bar">
      {children}
      {can.has('text') && <BarButton icon={<PencilLine />} label={textLabel(el)!} expanded={open === 'text'} onClick={(b) => onOpen('text', b)} />}
      {can.has('replace') && <BarButton icon={<Replace />} label="Replace" onClick={onReplace} />}
      <BarButton icon={<SlidersHorizontal />} label="Look" expanded={open === 'look'} onClick={(b) => onOpen('look', b)} />
      {can.has('crop') && <BarButton icon={<Crop />} label="Crop" expanded={open === 'crop'} onClick={(b) => onOpen('crop', b)} />}
      <BarButton icon={<Layers />} label="Arrange" expanded={open === 'arrange'} onClick={(b) => onOpen('arrange', b)} />
      {touch && canKeepShape(el) && <BarButton icon={<Proportions />} label="Shape" name="Keep shape" pressed={keepShape} onClick={() => onKeepShape(!keepShape)} />}
      <div className="tb-bar__end">
        <MoreBelow />
        <BarButton icon={<Trash2 />} label="Delete" danger onClick={onDelete} />
        <BarButton icon={<Check />} label="Done" onClick={onDone} />
      </div>
    </div>
  )
}
