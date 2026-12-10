// The compact form of the opening progress, shown on the resume prompt and in the workspace while thumbnails
// are still being made: a slim bar for the current phase and "Thumbnails 512 / 1,021".
import type { OpenProgress } from '../core/progress'
import { ProgressBar } from './kit'
import { count } from './OpeningView'

export function ProgressPill({ progress }: { progress: OpenProgress }) {
  const { done, total } = progress
  const pct = total === null ? null : total === 0 ? 100 : (done / total) * 100
  const text = total === null ? `${count(done)}` : `${count(done)} / ${count(total)}`
  return (
    <div className="tb-pill-progress">
      <span className="tb-pill-progress__text">Thumbnails <strong>{text}</strong></span>
      <span className="tb-pill-progress__bar">
        <ProgressBar value={pct} size="sm" label="Making thumbnails" valueText={`${text} thumbnails`} />
      </span>
    </div>
  )
}
