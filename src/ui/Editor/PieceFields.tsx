// The Inspector's fields for a travel piece: a text field per field (the postcard Message is multi-line, the
// day's Distance short), Weather and Mood as icon swatches with a "None" that removes the value, and the accent
// colour. Text commits on blur or Enter, so each edit is one undo step; a swatch or colour change is one too.
import type { ApplyOptions } from '../../core/ops'
import { Minus } from 'lucide-react'
import type { PieceEl } from '../../core/model'
import { LIMITS } from '../../core/serialize'
import { MOOD, PIECE_FIELDS, WEATHER, icon, type PieceChoice } from '../../core/pieces'
import { bundledStickerUrl } from '../stickers'
import { Field } from './Field'
import { SwatchGroup, type SwatchOption } from './PagePaper'

export interface PieceFieldsProps {
  el: PieceEl
  /** Sets a field; '' removes it. */
  onField(key: string, value: string, opts?: ApplyOptions): void
  onColor(hex: string): void
  /** Each letter typed is applied at once (see Field). */
  live?: boolean
  /** The book's language. */
  lang?: string
}

const NONE = 'none'
const CHOICES: Record<string, PieceChoice[]> = { weather: WEATHER, mood: MOOD }

const choiceOptions = (list: PieceChoice[]): SwatchOption<string>[] => [
  { value: NONE, label: 'None', style: {}, icon: <Minus className="tb-paper__icon" /> },
  ...list.map((c) => ({
    value: c.id, label: c.label, style: {},
    icon: <img src={bundledStickerUrl(icon(c.twemoji)) ?? undefined} alt="" className="tb-piece__icon" draggable={false} />,
  })),
]

export function PieceFields({ el, onField, onColor, live, lang }: PieceFieldsProps) {
  return (
    <>
      {PIECE_FIELDS[el.kind].map(({ key, label }) => {
        const list = CHOICES[key]
        if (el.kind === 'day' && list) {
          const value = el.fields[key] && list.some((c) => c.id === el.fields[key]) ? el.fields[key] : NONE
          return (
            <SwatchGroup key={key} label={label} options={choiceOptions(list)} value={value} className="tb-piece__choices"
              onSelect={(v) => onField(key, v === NONE ? '' : v)} />
          )
        }
        return (
          <Field key={key} label={label} value={el.fields[key] ?? ''} maxLength={LIMITS.stringChars}
            multiline={el.kind === 'postcard' && key === 'message'} lang={key === 'message' ? lang : undefined}
            className={el.kind === 'day' && key === 'distance' ? 'tb-editor__field--short' : undefined}
            onCommit={(v, opts) => onField(key, v, opts)} live={live ? (v, opts) => onField(key, v, opts) : undefined} />
        )
      })}
      <Field label="Colour" type="color" value={el.color} onCommit={onColor} />
    </>
  )
}
