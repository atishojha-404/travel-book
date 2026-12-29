// The bar while several things are selected, or being chosen one after another by finger, on phones and tablets.
import { Check, CopyPlus, Layers, SquareDashedMousePointer, Trash2 } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { BarButton, type DrawerId } from './CompactBar'
import { MoreBelow } from './MoreBelow'
import type { Arrange } from './useArrange'

interface Props {
  arrange: Arrange
  open: DrawerId | null
  onOpen(d: DrawerId, button: HTMLButtonElement): void
  onDone(): void
  /** Set when the bar this one replaces had the focus, and by this one when it goes with it. */
  takeFocus: RefObject<boolean>
  children?: ReactNode
}

export function SeveralBar({ arrange, open, onOpen, onDone, takeFocus, children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = box.current
    if (takeFocus.current || document.activeElement === document.body) bar?.querySelector<HTMLElement>('.tb-bar__btn')?.focus()
    takeFocus.current = false
    return () => { if (bar?.contains(document.activeElement)) takeFocus.current = true }
  }, [takeFocus])
  const some = arrange.count > 0
  // The buttons that need something selected go with the last of it.
  useLayoutEffect(() => {
    if (some || !takeFocus.current) return
    box.current?.querySelector<HTMLElement>('.tb-bar__btn')?.focus()
    takeFocus.current = false
  }, [some, takeFocus])
  return (
    <div ref={box} role="toolbar" aria-label="Selected" className="tb-bar">
      {children}
      <span className="tb-bar__count">{arrange.count} selected</span>
      <BarButton icon={<SquareDashedMousePointer />} label="All" name="Select all" onClick={arrange.all} />
      {some && <BarButton icon={<Layers />} label="Arrange" expanded={open === 'arrange'} onClick={(b) => onOpen('arrange', b)} />}
      {some && <BarButton icon={<CopyPlus />} label="Duplicate" onClick={arrange.duplicate} />}
      <div className="tb-bar__end">
        <MoreBelow />
        {some && <BarButton icon={<Trash2 />} label="Delete" danger onClick={arrange.remove} />}
        <BarButton icon={<Check />} label="Done" onClick={onDone} />
      </div>
    </div>
  )
}
