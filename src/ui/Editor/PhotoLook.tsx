// The Inspector's photo look: a Frame radiogroup (small drawings of each frame) and a Filter radiogroup (the photo's
// thumbnail in each treatment), each with "Use on all photos" under it. Not offered for crew faces.
import type { CSSProperties } from 'react'
import { FILTER_IDS, type Element, type FilterId, type FrameId } from '../../core/model'
import { FILTER_LABEL } from '../../core/filters'
import { FILM } from '../../core/style'
import { usePhotoUrl } from '../assets'
import { Button } from '../kit'
import { filterCss } from '../render/FilterDefs'
import { SwatchGroup, type SwatchOption } from './PagePaper'

type Photo = Extract<Element, { type: 'photo' }>
type FilterChoice = FilterId | 'original'

/** Swatch order and names: the frames people reach for first, None last. */
const FRAME_CHOICES: [FrameId, string][] = [
  ['polaroid', 'Polaroid'], ['border', 'White border'], ['rounded', 'Rounded'], ['round', 'Round'], ['film', 'Film strip'], ['none', 'None'],
]
const FILTER_CHOICES: FilterChoice[] = ['original', ...FILTER_IDS]

const toFilter = (c: FilterChoice): FilterId | null => (c === 'original' ? null : c)

/** A frame swatch's paper: light, as the frame is printed on a page whatever the app theme. */
const FRAME_SWATCH: CSSProperties = { background: '#f4efe4' }
const FILM_SWATCH: CSSProperties = { background: FILM.color }

const FilmHoles = () => <span className="tb-look__holes">{[0, 1, 2, 3].map((i) => <span key={i} />)}</span>

/** A small CSS drawing of a frame around a stand-in picture (sky over land). */
function FrameDrawing({ frame }: { frame: FrameId }) {
  return (
    <span data-frame={frame} className={`tb-look__frame tb-look__frame--${frame}`}>
      {frame === 'film' && <FilmHoles />}
      <span className="tb-look__pic" />
      {frame === 'film' && <FilmHoles />}
    </span>
  )
}

function FilterThumb({ src, filter, brighten }: { src: string | null; filter?: FilterId; brighten?: boolean }) {
  return src
    ? <img src={src} alt="" draggable={false} className="tb-look__thumb" style={{ filter: filterCss(filter, brighten) }} />
    : <span className="tb-look__thumb tb-look__thumb--empty" />
}

export interface PhotoLookProps {
  el: Photo
  onFrame(frame: FrameId): void
  onFilter(filter: FilterId | null): void
  /** Brighten for print, on or off. */
  onBrighten(on: boolean): void
  onAllFrames(frame: FrameId): void
  onAllFilters(filter: FilterId | null): void
  /** A panorama half stays frameless, so the Frame picker is not offered. */
  hideFrames?: boolean
}

export function PhotoLook({ el, onFrame, onFilter, onBrighten, onAllFrames, onAllFilters, hideFrames = false }: PhotoLookProps) {
  const url = usePhotoUrl(el.photoId)
  const src = url.state === 'ready' ? url.value : null
  const filter: FilterChoice = el.filter ?? 'original'

  const frameOptions: SwatchOption<FrameId>[] = FRAME_CHOICES.map(([value, label]) => ({
    value, label, style: value === 'film' ? FILM_SWATCH : FRAME_SWATCH, icon: <FrameDrawing frame={value} />,
  }))
  const filterOptions: SwatchOption<FilterChoice>[] = FILTER_CHOICES.map((value) => ({
    value, label: FILTER_LABEL[value], style: {}, icon: <FilterThumb src={src} filter={toFilter(value) ?? undefined} brighten={el.brighten} />,
  }))

  return (
    <div className="tb-look">
      {!hideFrames && (
        <>
          <SwatchGroup label="Frame" options={frameOptions} value={el.frame} onSelect={(v) => onFrame(v)} className="tb-look__options" />
          <Button size="sm" variant="ghost" className="tb-look__all" onClick={() => onAllFrames(el.frame)}>
            Use this frame on all photos
          </Button>
        </>
      )}
      <SwatchGroup label="Filter" options={filterOptions} value={filter} onSelect={(v) => onFilter(toFilter(v))} className="tb-look__options" />
      <Button size="sm" variant="ghost" className="tb-look__all" onClick={() => onAllFilters(el.filter ?? null)}>
        Use this filter on all photos
      </Button>
      <label className="tb-look__brighten">
        <input type="checkbox" aria-describedby="tb-brighten-hint" checked={el.brighten === true} onChange={(e) => onBrighten(e.target.checked)} />
        <span>Brighten for print</span>
      </label>
      <p id="tb-brighten-hint" className="tb-hint">Lifts shadows so the photo doesn&apos;t print murky</p>
    </div>
  )
}
