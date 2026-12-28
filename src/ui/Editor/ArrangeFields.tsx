// The buttons for what is done with the selected things as a whole: in the panel on a laptop, in a drawer elsewhere.
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceBetween, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceBetween, ArrowDown, ArrowUp, BringToFront, ClipboardPaste, Copy, CopyPlus, ListChecks, Scissors, SendToBack } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Align } from '../../core/arrange'
import { Button, IconButton } from '../kit'
import type { Arrange } from './useArrange'

const ALIGN: [Align, string, ReactNode][] = [
  ['left', 'Line up on the left', <AlignStartVertical />], ['middle', 'Line up on their middle', <AlignCenterVertical />], ['right', 'Line up on the right', <AlignEndVertical />],
  ['top', 'Line up at the top', <AlignStartHorizontal />], ['centre', 'Line up on their centre', <AlignCenterHorizontal />], ['bottom', 'Line up at the bottom', <AlignEndHorizontal />],
]

interface Props {
  arrange: Arrange
  /** Half of a photo across both pages: it has its place from both, and can only be copied. */
  wide?: boolean
  /** Starts choosing several, for those without a Shift key; absent once that is so. */
  onPickSeveral?(): void
}

export function ArrangeFields({ arrange, wide = false, onPickSeveral }: Props) {
  const { count } = arrange
  return (
    <>
      {count > 1 && (
        <>
          <p className="tb-arrange__title" aria-hidden="true">Line up</p>
          <div role="group" aria-label="Line up" className="tb-arrange tb-arrange--icons">
            {ALIGN.map(([to, label, icon]) => <IconButton key={to} variant="secondary" label={label} icon={icon} onClick={() => arrange.align(to)} />)}
          </div>
          <div role="group" aria-label="Space evenly" className="tb-arrange tb-arrange--two">
            <Button size="sm" icon={<AlignHorizontalSpaceBetween />} disabled={count < 3} onClick={() => arrange.space('across')}>Space across</Button>
            <Button size="sm" icon={<AlignVerticalSpaceBetween />} disabled={count < 3} onClick={() => arrange.space('down')}>Space down</Button>
          </div>
          {count < 3 && <p className="tb-hint">Select three or more to space them evenly.</p>}
        </>
      )}
      <div role="group" aria-label="Copy" className="tb-arrange tb-arrange--two">
        <Button size="sm" icon={<Copy />} title="Ctrl/Cmd+C" onClick={arrange.copy}>Copy</Button>
        {!wide && <Button size="sm" icon={<Scissors />} title="Ctrl/Cmd+X" onClick={arrange.cut}>Cut</Button>}
        {arrange.canPaste && <Button size="sm" icon={<ClipboardPaste />} title="Ctrl/Cmd+V" onClick={arrange.paste}>Paste</Button>}
        <Button size="sm" icon={<CopyPlus />} title="A copy beside it" onClick={arrange.duplicate}>Duplicate</Button>
      </div>
      {!wide && <div role="group" aria-label="Order" className="tb-arrange tb-arrange--two">
        <Button size="sm" icon={<BringToFront />} onClick={() => arrange.order('front')}>To front</Button>
        <Button size="sm" icon={<SendToBack />} onClick={() => arrange.order('back')}>To back</Button>
        <Button size="sm" icon={<ArrowUp />} title="In front of the next thing it lies under" onClick={() => arrange.order('forward')}>Forward</Button>
        <Button size="sm" icon={<ArrowDown />} title="Behind the next thing it lies on" onClick={() => arrange.order('backward')}>Backward</Button>
      </div>}
      {wide && <p className="tb-hint">It lies across both pages, behind everything else.</p>}
      {onPickSeveral && <div className="tb-arrange"><Button size="sm" icon={<ListChecks />} onClick={onPickSeveral}>Select several</Button></div>}
    </>
  )
}
