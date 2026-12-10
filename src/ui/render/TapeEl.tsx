import type { Element } from '../../core/model'
import { TAPE_CLIP_PATH, TAPE_OPACITY } from '../../core/style'
import { fill } from './common'

type Tape = Extract<Element, { type: 'tape' }>


export function TapeEl({ el }: { el: Tape }) {
  return <div data-testid="tape" style={{ ...fill, background: el.color, opacity: TAPE_OPACITY, clipPath: TAPE_CLIP_PATH,
    backgroundImage: 'linear-gradient(180deg, #fff3 0, #fff0 40%, #0000 60%, #0001 100%)' }} />
}
