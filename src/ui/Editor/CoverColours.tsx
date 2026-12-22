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
/** On cloth, the ready-made colours that are not cloth colours too: each is offered, and ticked, once. */
const BESIDE_CLOTHS = READY_MADE.filter(([, hex]) => !CLOTHS.some(([, cloth]) => cloth.toLowerCase() === hex.toLowerCase()))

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
  const readyMade = cloth ? BESIDE_CLOTHS : READY_MADE
  const all = [...(cloth ? CLOTHS : []), ...readyMade, ...fromPhoto]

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
        {group('Ready-made', readyMade)}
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
 * A visit lasts until the box is opened again or left for another control: "change" does not end it, since some browsers
 * send one at every colour while their colour window stays open.
 */
function ColourBox({ side, colour, own, setColour, onChange }: Pick<Props, 'side' | 'colour' | 'setColour' | 'onChange'> & { own: boolean }) {
  const usedId = useId()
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

  return (
    <div className="tb-cover__any">
      <label>
        <span className="tb-paper__label">Any colour</span>
        <input type="color" className="tb-input tb-editor__colour" value={colour.toLowerCase()} aria-describedby={own ? usedId : undefined}
          onChange={(e) => show(e.target.value)} onClick={end}
          // Still the focused element, only the browser's window lost focus: to the colour window, as like as not.
          onBlur={(e) => { if (document.activeElement !== e.currentTarget) end() }} />
      </label>
      {own && <span id={usedId} className="tb-cover__used">{`In use: ${colour.toLowerCase()}`}</span>}
    </div>
  )
}
