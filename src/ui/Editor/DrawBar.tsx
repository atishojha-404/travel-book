// The Drawing bar under the editor toolbar while drawing: the pen's colour and width, and Done. Colours are named
// ("Ink" is the book style's ink, so it follows a style change); the choices last while the editor is open.
import { Check } from 'lucide-react'
import type { StyleId } from '../../core/model'
import { PEN_WIDTHS, doodleColours } from '../../core/doodle'
import { Button } from '../kit'
import { SwatchGroup, type SwatchOption } from './PagePaper'

export type PenWidthId = (typeof PEN_WIDTHS)[number]['id']

interface Props {
  theme: StyleId
  /** The colour's name (see doodleColours). */
  color: string
  widthId: PenWidthId
  onColor(name: string): void
  onWidth(id: PenWidthId): void
  onDone(): void
}

/** The pen colour's hex for a name, falling back to the ink. */
export const penHex = (theme: StyleId, name: string): string => {
  const all = doodleColours(theme)
  return (all.find((c) => c.name === name) ?? all[0]).hex
}

/** The colour swatches (value = the colour's name), shared by the Drawing bar and the Inspector. */
export const doodleSwatches = (theme: StyleId): SwatchOption<string>[] =>
  doodleColours(theme).map((c) => ({ value: c.name, label: c.name, style: { background: c.hex } }))

export function DrawBar({ theme, color, widthId, onColor, onWidth, onDone }: Props) {
  const colours = doodleSwatches(theme)
  const widths: SwatchOption<PenWidthId>[] = PEN_WIDTHS.map((w) => ({
    value: w.id, label: w.label, style: {},
    icon: <span className="tb-draw__nib" style={{ width: w.mm * 4, height: w.mm * 4 }} />,
  }))
  const current = colours.some((c) => c.value === color) ? color : 'Ink'
  return (
    <div role="toolbar" aria-label="Drawing" className="tb-draw__bar">
      <SwatchGroup label="Colour" options={colours} value={current} onSelect={onColor} className="tb-draw__options tb-doodle__colours" />
      <SwatchGroup label="Width" options={widths} value={widthId} onSelect={onWidth} className="tb-draw__options" />
      <Button size="sm" icon={<Check />} onClick={onDone} className="tb-draw__done">Done</Button>
    </div>
  )
}
