// Pick the face of a crew member: drag a square over the photo and zoom it. The result is a
// square (in pixels) as fractions of the upright thumbnail, which the crew page draws as a circle.
import { useEffect, useState, type PointerEvent } from 'react'
import { defaultFaceCrop, faceSquare } from '../core/crew'
import type { Box } from '../core/model'
import { usePhotoUrl } from './assets'
import { coverFit } from '../core/style'
import { Button } from './kit'

const STAGE = 280 // longest displayed edge, px
const PREVIEW = 72
const MAX_ZOOM = 5

interface Props {
  photoId: string
  /** Existing crop to start from; otherwise the centred square of the shorter side. */
  initial?: Box
  onUse(crop: Box): void
  onCancel(): void
}

interface View { cx: number; cy: number; zoom: number }

export function FaceCrop({ photoId, initial, onUse, onCancel }: Props) {
  const src = usePhotoUrl(photoId)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  const [view, setView] = useState<View>({ cx: 0.5, cy: 0.5, zoom: 1 })
  const [drag, setDrag] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null)

  function loaded(w: number, h: number) {
    setNat({ w, h })
    const c = initial ?? defaultFaceCrop(w, h)
    setView({ cx: c.x + c.w / 2, cy: c.y + c.h / 2, zoom: Math.min(MAX_ZOOM, Math.max(1, Math.min(w, h) / (c.h * h))) })
  }

  const crop = nat ? faceSquare(nat.w, nat.h, view.cx, view.cy, 1 / view.zoom) : null
  const aspect = nat ? nat.w / nat.h : 1
  const dw = aspect >= 1 ? STAGE : STAGE * aspect, dh = dw / aspect

  const centre = (c: Box): { cx: number; cy: number } => ({ cx: c.x + c.w / 2, cy: c.y + c.h / 2 })

  function onDown(e: PointerEvent) {
    if (!crop) return
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* synthetic pointer */ }
    setDrag({ x: e.clientX, y: e.clientY, ...centre(crop) })
  }
  function onMove(e: PointerEvent) {
    if (!drag || !nat) return
    // Store the clamped centre so dragging back from the edge responds immediately.
    const c = faceSquare(nat.w, nat.h, drag.cx + (e.clientX - drag.x) / dw, drag.cy + (e.clientY - drag.y) / dh, 1 / view.zoom)
    setView((v) => ({ ...v, ...centre(c) }))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  if (src.state === 'missing') {
    return (
      <div className="tb-dialog-backdrop">
        <div className="tb-dialog" role="dialog" aria-modal="true" aria-label="Choose a face">
          <p>Photo missing: pick another photo.</p>
          <div className="tb-dialog-actions"><Button onClick={onCancel}>Cancel</Button></div>
        </div>
      </div>
    )
  }
  const url = src.state === 'ready' ? src.value : undefined
  const fit = crop && nat ? coverFit(crop, nat, { w: PREVIEW, h: PREVIEW }) : null
  return (
    <div className="tb-dialog-backdrop">
      <div className="tb-dialog tb-facecrop" role="dialog" aria-modal="true" aria-labelledby="tb-facecrop-title">
        <h2 id="tb-facecrop-title">Choose a face</h2>
        <p className="tb-hint">Drag the circle over the face, then zoom to fit.</p>
        <div className="tb-facecrop__body">
          <div className="tb-facecrop__stage" style={{ width: nat ? dw : undefined, height: nat ? dh : undefined }}>
            {url && (
              <img data-testid="face-crop-image" src={url} alt="" draggable={false}
                onLoad={(e) => loaded(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
                style={{ display: 'block', width: nat ? dw : undefined, height: nat ? dh : undefined, maxWidth: STAGE, maxHeight: STAGE }} />
            )}
            {crop && (
              <div data-testid="face-crop-square" className="tb-facecrop__square" onPointerDown={onDown} onPointerMove={onMove}
                onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}
                style={{ left: crop.x * dw, top: crop.y * dh, width: crop.w * dw, height: crop.h * dh }} />
            )}
          </div>
          <div className="tb-facecrop__side">
            <label className="tb-facecrop__zoom">
              Zoom
              <input type="range" className="tb-range" aria-label="Zoom" min={1} max={MAX_ZOOM} step={0.05} value={view.zoom} disabled={!nat}
                onChange={(e) => setView((v) => ({ ...v, zoom: Number(e.target.value) }))} />
            </label>
            <div aria-hidden className="tb-facecrop__preview" style={{ width: PREVIEW, height: PREVIEW }}>
              {url && fit && <img src={url} alt="" style={{ position: 'absolute', maxWidth: 'none', ...fit }} />}
            </div>
          </div>
        </div>
        <div className="tb-dialog-actions">
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" disabled={!crop} onClick={() => crop && onUse(crop)}>Use this face</Button>
        </div>
      </div>
    </div>
  )
}
