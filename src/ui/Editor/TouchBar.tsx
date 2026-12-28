// For a finger on a laptop's screen: zoom, and what can be done with the selected element, over the pages. What the
// Inspector beside them has is not repeated. Someone who only uses a mouse never sees it.
import { Check, PencilLine, Proportions, Replace, Trash2 } from 'lucide-react'
import type { Element } from '../../core/model'
import { BarButton } from './CompactBar'
import { canKeepShape, selectionActions, textLabel } from './SelectionBar'
import { ZoomButtons } from './ZoomButtons'

interface Props {
  el: Element | null
  /** How many are selected, while there can be several: all that is offered here is what is done with all. */
  several?: number | null
  zoom: number
  onZoom(z: number): void
  keepShape: boolean
  onKeepShape(on: boolean): void
  /** Types on the page. */
  onEditText(): void
  onReplace(opener: HTMLElement): void
  onDelete(): void
  onDone(): void
}

export function TouchBar({ el, several = null, zoom, onZoom, keepShape, onKeepShape, onEditText, onReplace, onDelete, onDone }: Props) {
  return (
    <div role="toolbar" aria-label="Touch" className="tb-touchbar">
      <ZoomButtons zoom={zoom} onZoom={onZoom} />
      {several !== null && (
        <>
          <span className="tb-bar__count">{several} selected</span>
          {several > 0 && <BarButton icon={<Trash2 />} label="Delete" danger onClick={onDelete} />}
          <BarButton icon={<Check />} label="Done" onClick={onDone} />
        </>
      )}
      {el && (
        <>
          {(el.type === 'text' || el.type === 'photo') && textLabel(el) && <BarButton icon={<PencilLine />} label={textLabel(el)!} onClick={onEditText} />}
          {selectionActions(el).includes('replace') && <BarButton icon={<Replace />} label="Replace" onClick={onReplace} />}
          {canKeepShape(el) && <BarButton icon={<Proportions />} label="Keep shape" pressed={keepShape} onClick={() => onKeepShape(!keepShape)} />}
          <BarButton icon={<Trash2 />} label="Delete" danger onClick={onDelete} />
          <BarButton icon={<Check />} label="Done" onClick={onDone} />
        </>
      )}
    </div>
  )
}
