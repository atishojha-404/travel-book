// Adjust which part of a photo its frame shows: drag to pan, slider to zoom. Works on a draft and writes the
// crop (fractions of the image) once at the end of each gesture, so a drag or a slider pull is one undo step.
import { RotateCcw } from 'lucide-react'
import { useRef, useState, type PointerEvent } from 'react'
import type { Box, FilterId } from '../../core/model'
import { coverFit, cropFromView, cropView, type CropView } from '../../core/style'
import { usePhotoUrl } from '../assets'
import { Button } from '../kit'
import { filterCss } from '../render/FilterDefs'

const FRAME_PX = 200 // longest edge of the preview frame
export const MAX_CROP_ZOOM = 6

interface Props {
  photoId: string
  crop: Box
  /** Picture window of the element (mm); only its aspect matters. */
  win: { w: number; h: number }
  /** Photo filter shown on the preview. */
  filter?: FilterId
  /** Brighten for print is on. */
  brighten?: boolean
  onCommit(crop: Box): void
}

export function CropTool({ photoId, crop, win, filter, brighten, onCommit }: Props) {
  const src = usePhotoUrl(photoId)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  const [draft, setDraft] = useState<CropView | null>(null)
  const drag = useRef<{ x: number; y: number; view: CropView } | null>(null)
  const fw = win.w >= win.h ? FRAME_PX : (FRAME_PX * win.w) / win.h
  const fh = (fw * win.h) / win.w
  const frame = { w: fw, h: fh }
  const view = draft ?? (nat ? cropView(crop, nat, frame) : null)
  const shown = view && nat ? cropFromView(view, nat, frame) : crop
  const fit = nat ? coverFit(shown, nat, frame) : null

  const commit = () => {
    if (draft && nat) onCommit(cropFromView(draft, nat, frame))
    setDraft(null)
  }

  function down(e: PointerEvent) {
    if (!view || e.button !== 0) return
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* synthetic pointer */ }
    drag.current = { x: e.clientX, y: e.clientY, view }
  }
  function move(e: PointerEvent) {
    const d = drag.current
    if (!d || !nat || !fit) return
    // Dragging the picture left shows more of its right side: the centre moves the other way.
    setDraft({ ...d.view, cx: d.view.cx - (e.clientX - d.x) / fit.width, cy: d.view.cy - (e.clientY - d.y) / fit.height })
  }
  function up() {
    if (!drag.current) return
    drag.current = null
    commit()
  }

  if (src.state === 'missing') return <p className="tb-hint">Photo missing: nothing to crop.</p>
  return (
    <div className="tb-editor__crop">
      <div data-testid="crop-frame" className="tb-editor__crop-frame" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        style={{ width: fw, height: fh }}>
        {src.state === 'ready' && (
          <img data-testid="crop-image" className="tb-editor__crop-img" src={src.value} alt="" draggable={false}
            onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={{ visibility: fit ? 'visible' : 'hidden', ...(fit ?? {}), filter: filterCss(filter, brighten) }} />
        )}
      </div>
      <label className="tb-editor__zoom">
        Zoom
        <input type="range" className="tb-range" aria-label="Crop zoom" min={1} max={MAX_CROP_ZOOM} step={0.05} value={view?.zoom ?? 1} disabled={!view}
          onChange={(e) => { if (view) setDraft({ ...view, zoom: Number(e.target.value) }) }}
          onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </label>
      <Button size="sm" variant="ghost" icon={<RotateCcw />} disabled={!nat} onClick={() => onCommit({ x: 0, y: 0, w: 1, h: 1 })}>Reset crop</Button>
    </div>
  )
}
