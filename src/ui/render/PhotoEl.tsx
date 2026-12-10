import { useState, type CSSProperties } from 'react'
import type { Box, Element } from '../../core/model'
import { usePhotoUrl } from '../assets'
import { fill } from './common'
import { FONT_STACK, INK_BLUE } from './fonts'

type Photo = Extract<Element, { type: 'photo' }>

/** Polaroid geometry (mm): picture inset from the white card, caption strip at the bottom. */
export const POLAROID_INSET = { side: 3, top: 3, bottom: 12 } as const

/** Image window (px) placed so the `crop` region (fractions of the image) cover-fills it. */
export function coverFit(crop: Box, nat: { w: number; h: number }, win: { w: number; h: number }) {
  const cw = Math.max(1e-6, crop.w) * nat.w, ch = Math.max(1e-6, crop.h) * nat.h
  const s = Math.max(win.w / cw, win.h / ch)
  const iw = nat.w * s, ih = nat.h * s
  const left = win.w / 2 - (crop.x + crop.w / 2) * iw
  const top = win.h / 2 - (crop.y + crop.h / 2) * ih
  // Never leave a gap: keep the image covering the window.
  return { width: iw, height: ih, left: Math.min(0, Math.max(win.w - iw, left)), top: Math.min(0, Math.max(win.h - ih, top)) }
}

function Picture({ photoId, crop, w, h, style }: { photoId: string; crop: Box; w: number; h: number; style?: CSSProperties }) {
  const src = usePhotoUrl(photoId)
  const [nat, setNat] = useState<{ url: string; w: number; h: number } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const base: CSSProperties = { position: 'absolute', overflow: 'hidden', background: '#d9d4cc', ...style }
  const url = src.state === 'ready' ? src.value : null
  if (src.state === 'missing' || (url && failed === url)) {
    return (
      <div data-testid="photo-missing" style={{ ...base, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6d675e', font: `${Math.max(9, Math.min(16, w / 10))}px system-ui, sans-serif`, textAlign: 'center' }}>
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
    const b = 1 * scale // 1 mm white ring, as in the PDF
    return <Picture photoId={el.photoId} crop={el.crop} w={W - 2 * b} h={H - 2 * b}
      style={{ inset: 0, borderRadius: '50%', border: `${b}px solid #fff`, boxShadow: '0 1px 3px #0003' }} />
  }
  if (el.frame !== 'polaroid') return <Picture photoId={el.photoId} crop={el.crop} w={W} h={H} style={{ inset: 0 }} />

  const s = POLAROID_INSET.side * scale, t = POLAROID_INSET.top * scale, bot = POLAROID_INSET.bottom * scale
  const fontPx = Math.min(7, POLAROID_INSET.bottom * 0.55) * scale
  return (
    <div style={{ ...fill, background: '#fffefa', boxShadow: '0 1px 2px #0003, 0 3px 8px #0002' }}>
      <Picture photoId={el.photoId} crop={el.crop} w={W - 2 * s} h={H - t - bot} style={{ left: s, top: t, right: s, bottom: bot }} />
      <div data-testid="caption" style={{
        position: 'absolute', left: s, right: s, bottom: 0, height: bot, display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: FONT_STACK.caveat, fontSize: fontPx, color: INK_BLUE, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1,
      }}>{el.caption}</div>
    </div>
  )
}
