import { useState, type CSSProperties } from 'react'
import type { Box, Element } from '../../core/model'
import { usePhotoUrl } from '../assets'
import { fill } from './common'
import { CREW_FACE_RING_MM, INK_BLUE, PHOTO_MISSING_BG, PHOTO_MISSING_INK, POLAROID_CAPTION_MM, POLAROID_CARD, POLAROID_INSET, PT_TO_MM, coverFit } from '../../core/style'
import { FONT_STACK } from './fonts'

type Photo = Extract<Element, { type: 'photo' }>

/** "Photo missing" lettering as the PDF draws it: Kalam, 7–14 pt by the window's width. */
export function missingFontPx(wPx: number, scale: number): number {
  const sizePt = Math.max(7, Math.min(14, (wPx / scale) * (72 / 25.4) / 10))
  return sizePt * PT_TO_MM * scale
}

function Picture({ photoId, crop, w, h, scale, style }: { photoId: string; crop: Box; w: number; h: number; scale: number; style?: CSSProperties }) {
  const src = usePhotoUrl(photoId)
  const [nat, setNat] = useState<{ url: string; w: number; h: number } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const base: CSSProperties = { position: 'absolute', overflow: 'hidden', background: PHOTO_MISSING_BG, ...style }
  const url = src.state === 'ready' ? src.value : null
  if (src.state === 'missing' || (url && failed === url)) {
    return (
      <div data-testid="photo-missing" style={{ ...base, display: 'flex', alignItems: 'center', justifyContent: 'center', color: PHOTO_MISSING_INK, fontFamily: FONT_STACK.kalam, fontSize: missingFontPx(w, scale), lineHeight: 1.15, textAlign: 'center' }}>
        Photo missing
      </div>
    )
  }
  const fit = url && nat?.url === url ? coverFit(crop, nat, { w, h }) : null
  return (
    <div style={base}>
      {url && (
        <img src={url} alt="" draggable={false} data-testid="photo-img"
          onLoad={(e) => setNat({ url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onError={() => setFailed(url)}
          style={{ position: 'absolute', maxWidth: 'none', userSelect: 'none', pointerEvents: 'none', visibility: fit ? 'visible' : 'hidden', ...(fit ?? {}) }} />
      )}
    </div>
  )
}

export function PhotoEl({ el, scale }: { el: Photo; scale: number }) {
  const W = el.box.w * scale, H = el.box.h * scale
  if (el.role === 'crew-face') {
    const b = CREW_FACE_RING_MM * scale // white ring, as in the PDF
    return <Picture photoId={el.photoId} crop={el.crop} w={W - 2 * b} h={H - 2 * b} scale={scale}
      style={{ inset: 0, borderRadius: '50%', border: `${b}px solid #fff`, boxShadow: '0 1px 3px #0003' }} />
  }
  if (el.frame !== 'polaroid') return <Picture photoId={el.photoId} crop={el.crop} w={W} h={H} scale={scale} style={{ inset: 0 }} />

  const s = POLAROID_INSET.side * scale, t = POLAROID_INSET.top * scale, bot = POLAROID_INSET.bottom * scale
  const fontPx = POLAROID_CAPTION_MM * scale
  return (
    <div style={{ ...fill, background: POLAROID_CARD, boxShadow: '0 1px 2px #0003, 0 3px 8px #0002' }}>
      <Picture photoId={el.photoId} crop={el.crop} w={W - 2 * s} h={H - t - bot} scale={scale} style={{ left: s, top: t, right: s, bottom: bot }} />
      <div data-testid="caption" style={{
        position: 'absolute', left: s, right: s, bottom: 0, height: bot, display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: FONT_STACK.caveat, fontSize: fontPx, color: INK_BLUE, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1,
      }}>{el.caption}</div>
    </div>
  )
}
