import type { Element } from '../../core/model'
import { fill } from './common'

type Tape = Extract<Element, { type: 'tape' }>

// Torn, zig-zag ends on the short sides.
const TORN = 'polygon(0 0, 100% 0, 98% 18%, 100% 36%, 98% 54%, 100% 72%, 98% 88%, 100% 100%, 0 100%, 2% 84%, 0 66%, 2% 48%, 0 30%, 2% 14%)'

export function TapeEl({ el }: { el: Tape }) {
  return <div data-testid="tape" style={{ ...fill, background: el.color, opacity: 0.6, clipPath: TORN,
    backgroundImage: 'linear-gradient(180deg, #fff3 0, #fff0 40%, #0000 60%, #0001 100%)' }} />
}
