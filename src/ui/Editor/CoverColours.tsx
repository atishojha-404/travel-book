// A cover's colours in the Book style panel: the cloth's own, the ready-made ones, a few from the cover photo, and the
// browser's colour box, whose drag shows live and is one undo step.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { COVER_COLOURS } from '../../core/coverColour'
import { colourNames } from '../../core/photoColours'
import type { Book } from '../../core/model'
import type { ApplyOptions, Op } from '../../core/ops'
import { CLOTH_COLOURS } from '../../core/style'
import { readPhotoColours } from '../../platform/photoColours'
import { usePhotoUrl } from '../assets'
import { SwatchGroup, capitalise, type SwatchOption } from './PagePaper'

const options = (colours: readonly (readonly [name: string, hex: string])[]): SwatchOption<string>[] =>
  colours.map(([name, hex]) => ({ value: name, label: capitalise(name), style: { background: hex } }))
const CLOTHS = Object.entries(CLOTH_COLOURS), READY_MADE = Object.entries(COVER_COLOURS)

const NONE: string[] = []
/** The colours of a photo: none while they are worked out, or when it can't be read. An answer for an earlier photo is dropped. */
function usePhotoColours(photoId: string | null): string[] {
  const src = usePhotoUrl(photoId ?? '')
  const url = src.state === 'ready' ? src.value : null
  const [read, setRead] = useState<{ url: string; colours: string[] } | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    readPhotoColours(url).then((colours) => { if (live) setRead({ url, colours }) }, () => { if (live) setRead({ url, colours: NONE }) })
    return () => { live = false }
  }, [url])
  return url && read?.url === url ? read.colours : NONE
}

interface Props {
  side: 'front' | 'back'
  /** The colour the cover has, '#rrggbb'. */
  colour: string
  cloth: boolean
  photoId: string | null
  /** The change to a colour; the same book for the one it has. */
  setColour(hex: string): Op
  onChange(op: Op, opts?: ApplyOptions): void
}

export function CoverColours({ side, colour, cloth, photoId, setColour, onChange }: Props) {
  const labelId = useId()
  const found = usePhotoColours(photoId)
  const fromPhoto = useMemo(() => { const names = colourNames(found); return found.map((hex, i) => [names[i], hex] as const) }, [found])
  const all = [...(cloth ? CLOTHS : []), ...READY_MADE, ...fromPhoto]

  const group = (label: string, colours: readonly (readonly [string, string])[]) => (
    <SwatchGroup label={label} options={options(colours)} className="tb-paper__options--colours tb-cover__colours"
      value={colours.find(([, hex]) => hex.toLowerCase() === colour.toLowerCase())?.[0] ?? null}
      onSelect={(name) => onChange(setColour(colours.find(([n]) => n === name)![1]))} />
  )
  return (
    <>
      {cloth && group('Cloth colour', CLOTHS)}
      <div role="group" aria-labelledby={labelId}>
        <span id={labelId} className={cloth ? 'tb-sr-only' : 'tb-cover__label'}>Colour</span>
        {group('Ready-made', READY_MADE)}
        {fromPhoto.length > 0 && group('From your photo', fromPhoto)}
        <ColourBox side={side} colour={colour} own={all.every(([, hex]) => hex.toLowerCase() !== colour.toLowerCase())} setColour={setColour} onChange={onChange} />
      </div>
    </>
  )
}

/** One visit to the colour box: the book it began with, and the last colour and book it made. */
interface Visit { from: Book; hex: string; last: Book }

/**
 * The browser's colour box. Every colour it passes over is made from the book as it was when the box opened, so words
 * the owner coloured are never taken for the app's on the way, and going back to the first colour leaves nothing to undo.
 */
function ColourBox({ side, colour, own, setColour, onChange }: Pick<Props, 'side' | 'colour' | 'setColour' | 'onChange'> & { own: boolean }) {
  const usedId = useId()
  const box = useRef<HTMLInputElement>(null)
  const visit = useRef<Visit | null>(null)
  const count = useRef(0)
  const show = (hex: string) => onChange((b) => {
    const v = visit.current?.last === b ? visit.current : null
    if (v?.hex === hex) return b
    const from = v?.from ?? b, next = setColour(hex)(from)
    if (next !== b) visit.current = { from, hex, last: next }
    return next
  }, { mergeKey: `cover-colour:${side}:${count.current}`, gesture: true })
  const end = () => { visit.current = null; count.current++ }

  // React's onChange follows the drag; that the box has closed only the native event tells.
  const closed = useRef(() => {})
  closed.current = () => { show(box.current!.value); end() }
  useEffect(() => {
    const el = box.current!, done = () => closed.current()
    el.addEventListener('change', done)
    return () => el.removeEventListener('change', done)
  }, [])

  return (
    <div className="tb-cover__any">
      <label>
        <span className="tb-paper__label">Any colour</span>
        <input ref={box} type="color" className="tb-input tb-editor__colour" value={colour.toLowerCase()} aria-describedby={own ? usedId : undefined}
          onChange={(e) => show(e.target.value)} onBlur={end} />
      </label>
      {own && <span id={usedId} className="tb-cover__used">{`In use: ${colour.toLowerCase()}`}</span>}
    </div>
  )
}
