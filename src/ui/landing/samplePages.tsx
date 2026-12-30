// The pages of the book on the landing page: what the app makes, drawn small, with its own pictures and stickers. The
// trip and the people are made up. All sizes are in hundredths of the page's width (--u, see landing.css).
import type { CSSProperties, ReactNode } from 'react'
import { publicUrl } from '../../platform/publicUrl'

type Scene = 'beach' | 'city' | 'desert' | 'forest' | 'mountains' | 'snow'
const u = (n: number) => `calc(var(--u) * ${n})`
const at = (x: number, y: number, w: number, r = 0): CSSProperties => ({ left: u(x), top: u(y), width: u(w), rotate: r ? `${r}deg` : undefined })
const size = (n: number, more: CSSProperties = {}): CSSProperties => ({ fontSize: u(n), ...more })

const Pic = ({ of }: { of: string }) => <img src={publicUrl(of)} alt="" draggable={false} decoding="async" />
function Photo({ scene, x, y, w, r, caption, tick, out, shift = 50 }: { scene: Scene; x: number; y: number; w: number; r?: number; caption?: string; tick?: boolean; out?: boolean; shift?: number }) {
  return (
    <div className={`tb-sample__photo${out ? ' tb-sample__photo--out' : ''}`} style={{ ...at(x, y, w, r), '--from': `${shift}%` } as CSSProperties}>
      <Pic of={`illustrations/${scene}.svg`} />
      {caption && <span style={size(6.4)}>{caption}</span>}
      {tick && <svg className="tb-sample__tick" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9.5" /><path d="M5.5 10.5 9 14l6-7.5" /></svg>}
    </div>
  )
}
const Tape = ({ x, y, r, color }: { x: number; y: number; r: number; color: string }) => <i className="tb-sample__tape" style={{ ...at(x, y, 20, r), background: color }} />
const Sticker = ({ file, x, y, w, r }: { file: string; x: number; y: number; w: number; r?: number }) => <div className="tb-sample__at" style={at(x, y, w, r)}><Pic of={`stickers/${file}.svg`} /></div>
const Hand = ({ x, y, w, s, r, children }: { x: number; y: number; w: number; s: number; r?: number; children: ReactNode }) => <p className="tb-sample__hand" style={{ ...at(x, y, w, r), ...size(s) }}>{children}</p>
const Page = ({ kind, children }: { kind: string; children?: ReactNode }) => <div className={`tb-sample tb-sample--${kind}`}>{children}</div>
/** One picture over two pages: each shows its half. */
const Half = ({ side }: { side: 'left' | 'right' }) => <Page kind={`wide-${side}`}><Pic of="illustrations/snow.svg" /></Page>

const CREW: [name: string, scene: Scene, words: string][] = [['Maya', 'forest', 'always first up the hill'], ['Tom', 'beach', 'brought too many socks'], ['Asha', 'city', 'knew every tea house']]

export const SAMPLE_FACES: readonly ReactNode[] = [
  <Page key="cover" kind="cover">
    <Hand x={8} y={9} w={84} s={17}>Ten days in the hills</Hand>
    <div className="tb-sample__at" style={at(8, 48, 84)}><Pic of="illustrations/mountains.svg" /></div>
    <p className="tb-sample__type" style={{ ...at(8, 114, 84), ...size(5.4) }}>Maya, Tom &amp; Asha</p>
  </Page>,

  <Page key="pick-1" kind="table">
    <Photo scene="mountains" x={7} y={9} w={50} r={-5} tick />
    <Photo scene="mountains" x={42} y={33} w={48} r={6} out shift={58} />
    <Photo scene="forest" x={8} y={56} w={46} r={3} tick />
    <Photo scene="beach" x={44} y={84} w={48} r={-4} tick />
  </Page>,
  <Page key="pick-2" kind="table">
    <Photo scene="city" x={8} y={8} w={48} r={4} tick />
    <Photo scene="snow" x={46} y={36} w={46} r={-6} tick />
    <Photo scene="snow" x={7} y={62} w={44} r={-3} out shift={40} />
    <Photo scene="desert" x={42} y={86} w={50} r={5} tick />
  </Page>,

  <Page key="day-1" kind="lined">
    <Hand x={9} y={6} w={82} s={14}>Day 3</Hand>
    <p className="tb-sample__type" style={{ ...at(9, 23, 82), ...size(4.6) }}>Over the first pass</p>
    <Photo scene="mountains" x={10} y={31} w={47} r={-3} caption="breakfast view" />
    <Photo scene="forest" x={43} y={81} w={46} r={4} caption="lost, a little" />
    <Tape x={23} y={28} r={-8} color="#f4d03f" /><Tape x={57} y={78} r={9} color="#8fbf9f" />
  </Page>,
  <Page key="day-2" kind="lined">
    <svg className="tb-sample__map" style={at(10, 10, 80, 1.5)} viewBox="0 0 80 52">
      <path className="hill" d="M4 14q12-9 24-2t22-4 26 4M3 27q14-8 27-1t23-3 24 3M4 41q15-8 28-1t22-3 22 3" />
      <path className="way" d="M9 42C20 43 20 30 31 30s10-13 21-13 9 6 19-6" />
      <circle cx="9" cy="42" r="2.2" /><circle cx="31" cy="30" r="2.2" /><circle cx="52" cy="17" r="2.2" /><circle cx="71" cy="11" r="3" className="end" />
    </svg>
    <Hand x={11} y={72} w={80} s={8.6}>We set off before the sun did. Tom counted eleven bridges, Asha says nine. Best soup of the trip.</Hand>
    <Sticker file="1f97e" x={70} y={109} w={14} r={-10} />
  </Page>,

  <Page key="style-1" kind="kraft">
    <Photo scene="city" x={13} y={14} w={58} r={-4} caption="market day" />
    <Tape x={32} y={9} r={5} color="#e58f6f" />
    <Sticker file="1f35c" x={71} y={26} w={19} r={12} /><Sticker file="1f68c" x={10} y={77} w={21} r={-8} />
    <div className="tb-sample__stamp" style={{ ...at(42, 82, 46, -9), ...size(6) }}><b>HILL TOWN</b><span>DAY 5</span></div>
    <svg className="tb-sample__doodle" style={at(12, 107, 34, 0)} viewBox="0 0 34 14"><path d="M1 9c5-9 8 6 12-1s6 6 10-1 6 1 10-4M27 1l6 1-2 6" /></svg>
  </Page>,
  <Page key="style-2" kind="kraft">
    <div className="tb-sample__ticket" style={{ ...at(9, 12, 82, 3), ...size(5) }}><b>NIGHT BUS</b><span>Lakeside → Hill Town</span><span>Seat 14 · Window</span></div>
    <Photo scene="desert" x={27} y={52} w={60} r={3} caption="nobody slept" />
    <Tape x={48} y={47} r={-6} color="#7fb0c9" />
    <Sticker file="1f392" x={9} y={60} w={16} r={-9} /><Sticker file="2b50" x={12} y={101} w={14} r={10} />
    <svg className="tb-sample__doodle" style={at(38, 102, 24, 0)} viewBox="0 0 24 20"><path d="M12 18C-4 8 5-2 12 6c7-8 16 2 0 12Z" /></svg>
  </Page>,

  <Page key="friends-1" kind="plain">
    <p className="tb-sample__type" style={{ ...at(10, 24, 80), ...size(5), textAlign: 'center' }}>This copy belongs to</p>
    <Hand x={10} y={33} w={80} s={24}><span className="tb-sample__centre">Tom</span></Hand>
    <Hand x={14} y={70} w={72} s={8.6} r={-1}>For the one who carried the heavy bag and never said so. Same again next year?</Hand>
    <Sticker file="2764" x={43} y={108} w={13} r={-8} />
  </Page>,
  <Page key="friends-2" kind="plain">
    <Hand x={9} y={6} w={82} s={14}>The crew</Hand>
    {CREW.map(([name, scene, words], i) => (
      <div key={name}>
        <div className="tb-sample__face" style={at(11, 30 + i * 32, 25)}><Pic of={`illustrations/${scene}.svg`} /></div>
        <Hand x={42} y={31 + i * 32} w={50} s={11}>{name}</Hand><Hand x={42} y={44 + i * 32} w={50} s={6.6}>{words}</Hand>
      </div>
    ))}
  </Page>,

  <Half key="print-1" side="left" />,
  <Half key="print-2" side="right" />,

  <Page key="back" kind="back">
    <p className="tb-sample__hand" style={{ ...at(10, 54, 80), ...size(11), textAlign: 'center' }}>Until the next one</p>
  </Page>,
]
