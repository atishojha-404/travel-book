import type { Book, Element } from '../../core/model'
import { useStickerUrl } from '../assets'
import { fill } from './common'

type Sticker = Extract<Element, { type: 'sticker' }>

export function StickerEl({ el, userStickers }: { el: Sticker; userStickers: Book['userStickers'] }) {
  const url = useStickerUrl(el.stickerId, userStickers)
  if (url.state !== 'ready') {
    return <div style={{ ...fill, border: url.state === 'missing' ? '1px dashed #9998' : 'none', borderRadius: 4 }} />
  }
  return <img src={url.value} alt="" draggable={false} data-sticker-id={el.stickerId}
    style={{ ...fill, width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none', userSelect: 'none', filter: 'drop-shadow(0 1px 1px #0003)' }} />
}
