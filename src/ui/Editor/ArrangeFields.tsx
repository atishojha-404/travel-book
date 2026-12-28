// The buttons for what is done with the selected things as a whole: in the panel on a laptop, in a drawer elsewhere.
import { ArrowDown, ArrowUp, BringToFront, SendToBack } from 'lucide-react'
import { Button } from '../kit'
import type { Arrange } from './useArrange'

export function ArrangeFields({ arrange }: { arrange: Arrange }) {
  return (
    <div role="group" aria-label="Order" className="tb-arrange">
      <Button size="sm" icon={<BringToFront />} onClick={() => arrange.order('front')}>To front</Button>
      <Button size="sm" icon={<SendToBack />} onClick={() => arrange.order('back')}>To back</Button>
      <Button size="sm" icon={<ArrowUp />} title="In front of the next thing it lies under" onClick={() => arrange.order('forward')}>Forward</Button>
      <Button size="sm" icon={<ArrowDown />} title="Behind the next thing it lies on" onClick={() => arrange.order('backward')}>Backward</Button>
    </div>
  )
}
