// Zooming by a press: the same as with two fingers, for one, and for a mouse on small screens.
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react'
import { IconButton } from '../kit'
import { ZOOM_MAX } from './gestures'

const STEPS = [1, 1.5, 2.25, 3.375, ZOOM_MAX]
/** A pinch ends anywhere between the steps: the next one is at least this much further. */
const NEAR = 1.02

export function ZoomButtons({ zoom, onZoom }: { zoom: number; onZoom(z: number): void }) {
  const zoomed = zoom > 1
  return (
    <div role="group" aria-label="Zoom" className="tb-zoom">
      <span role="status" className="tb-sr-only">{zoomed ? `Zoom ${Math.round(zoom * 100)}%` : ''}</span>
      {/* Fitted there is nothing to zoom out of, and the buttons would only cover the page. */}
      {zoomed && <IconButton label="Fit" icon={<Maximize />} onClick={() => onZoom(1)} />}
      {zoomed && <IconButton label="Zoom out" icon={<ZoomOut />} onClick={() => onZoom([...STEPS].reverse().find((s) => s * NEAR < zoom) ?? 1)} />}
      <IconButton label="Zoom in" icon={<ZoomIn />} disabled={zoom >= ZOOM_MAX} onClick={() => onZoom(STEPS.find((s) => s > zoom * NEAR) ?? ZOOM_MAX)} />
    </div>
  )
}
