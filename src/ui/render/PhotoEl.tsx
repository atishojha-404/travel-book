import { useState, type CSSProperties } from 'react'
import type { Box, Element, FilterId, StyleId } from '../../core/model'
import { photoMissing, type LangId } from '../../core/lang'
import { usePhotoUrl } from '../assets'
import { fill } from './common'
import { CREW_FACE_RING_MM, FILM, PHOTO_MISSING_BG, PHOTO_MISSING_INK, POLAROID_CARD, POLAROID_INSET, PT_TO_MM, coverFit, filmHoles, pictureWindowBox, pictureWindowHasRoom, roundedRadius } from '../../core/style'
import { captionLook } from '../../core/styles'
import { filterCss } from './FilterDefs'
import { FONT_STACK } from './fonts'

type Photo = Extract<Element, { type: 'photo' }>

/** "Photo missing" lettering as the PDF draws it: Kalam, 7–14 pt by the window's width. */
export function missingFontPx(wPx: number, scale: number): number {
  const sizePt = Math.max(7, Math.min(14, (wPx / scale) * (72 / 25.4) / 10))
  return sizePt * PT_TO_MM * scale
}

function Picture({ photoId, crop, w, h, scale, filter, brighten, style, lang }: { photoId: string; crop: Box; w: number; h: number; scale: number; filter?: FilterId; brighten?: boolean; style?: CSSProperties; lang: LangId }) {
  const src = usePhotoUrl(photoId)
  const [nat, setNat] = useState<{ url: string; w: number; h: number } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const base: CSSProperties = { position: 'absolute', overflow: 'hidden', background: PHOTO_MISSING_BG, ...style }
  const url = src.state === 'ready' ? src.value : null
  if (src.state === 'missing' || (url && failed === url)) {
    // Same window and clip as the photo, never filtered.
    return (
      <div data-testid="photo-missing" style={{ ...base, display: 'flex', alignItems: 'center', justifyContent: 'center', color: PHOTO_MISSING_INK, fontFamily: FONT_STACK.kalam, fontSize: missingFontPx(w, scale), lineHeight: 1.15, textAlign: 'center' }}>
        {photoMissing(lang)}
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
          style={{ position: 'absolute', maxWidth: 'none', userSelect: 'none', pointerEvents: 'none', visibility: fit ? 'visible' : 'hidden', ...(fit ?? {}), filter: filterCss(filter, brighten) }} />
      )}
    </div>
  )
}

/** Today's screen-only drop shadow (the PDF stays flat). */
const SHADOW = '0 1px 2px #0003, 0 3px 8px #0002'

export function PhotoEl({ el, scale, theme, lang = 'en' }: { el: Photo; scale: number; theme: StyleId; lang?: LangId }) {
  const W = el.box.w * scale, H = el.box.h * scale
  if (el.role === 'crew-face') {
    const b = CREW_FACE_RING_MM * scale // white ring, as in the PDF
    return <Picture photoId={el.photoId} crop={el.crop} w={W - 2 * b} h={H - 2 * b} scale={scale} lang={lang}
      style={{ inset: 0, borderRadius: '50%', border: `${b}px solid #fff`, boxShadow: '0 1px 3px #0003' }} />
  }
  const win = pictureWindowBox(el)
  // No picture (nor placeholder) when the frame leaves it no room, as the PDF.
  const room = pictureWindowHasRoom(el)
  const picture = (style: CSSProperties) => room &&
    <Picture photoId={el.photoId} crop={el.crop} w={win.w * scale} h={win.h * scale} scale={scale} filter={el.filter} brighten={el.brighten} style={style} lang={lang} />
  // The window inside a card or strip, placed in px from the shared mm geometry.
  const placed: CSSProperties = { left: win.x * scale, top: win.y * scale, width: win.w * scale, height: win.h * scale }

  switch (el.frame) {
    case 'polaroid': {
      // Insets rather than a size so an old diary page's DOM is unchanged; they equal pictureWindowBox's polaroid window.
      const s = POLAROID_INSET.side * scale, t = POLAROID_INSET.top * scale, bot = POLAROID_INSET.bottom * scale
      const cap = captionLook(theme)
      return (
        <div style={{ ...fill, background: POLAROID_CARD, boxShadow: SHADOW }}>
          {picture({ left: s, top: t, right: s, bottom: bot })}
          <div data-testid="caption" style={{
            position: 'absolute', left: s, right: s, bottom: 0, height: bot, display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: FONT_STACK[cap.font], fontSize: cap.sizeMm * scale, color: cap.color,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1,
          }}>{el.caption}</div>
        </div>
      )
    }
    case 'border':
      return <div style={{ ...fill, background: POLAROID_CARD, boxShadow: SHADOW }}>{picture(placed)}</div>
    case 'film':
      return (
        <div style={{ ...fill, background: FILM.color, boxShadow: SHADOW }}>
          {filmHoles(el.box.w, el.box.h).map((b, i) => (
            <div key={i} data-testid="film-hole" style={{ position: 'absolute', left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale, borderRadius: FILM.holeRadius * b.w * scale, background: FILM.hole }} />
          ))}
          {picture(placed)}
        </div>
      )
    case 'rounded':
      return picture({ inset: 0, borderRadius: roundedRadius(el.box.w, el.box.h) * scale, boxShadow: SHADOW })
    case 'round':
      return picture({ inset: 0, borderRadius: '50%', boxShadow: SHADOW })
    default:
      return picture({ inset: 0 })
  }
}
