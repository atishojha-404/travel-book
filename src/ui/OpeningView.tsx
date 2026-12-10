// The progress card shown in place of the start screen while a trip folder opens: the phase, a count, the
// overall percent and, once there is enough to go on, a time-left estimate for the current phase.
import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { formatTimeLeft, overallPercent, timeLeft, type OpenPhase, type OpenProgress } from '../core/progress'
import { Card, ProgressBar } from './kit'

export const PHASE_TITLES: Record<Exclude<OpenPhase, 'done'>, string> = {
  listing: 'Finding photos',
  reading: 'Reading dates and cameras',
  thumbnails: 'Making thumbnails',
}

const STEPS = ['listing', 'reading', 'thumbnails'] as const

export const count = (n: number): string => n.toLocaleString()

/** "12 found" while the total is unknown, otherwise "40 / 100". */
export function countText(p: OpenProgress): string {
  return p.total === null ? `${count(p.done)} found` : `${count(p.done)} / ${count(p.total)}`
}

interface Props {
  folderName: string
  progress: OpenProgress
  /** The current time (ms), from a ticking clock, so the estimate moves while counts are idle. */
  now: number
  /** The list of files that could not be read; shown inside an expandable section when there are any. */
  failures: ReactNode
}

export function OpeningView({ folderName, progress, now, failures }: Props) {
  const phase = progress.phase === 'done' ? 'thumbnails' : progress.phase
  const title = PHASE_TITLES[phase]
  const pct = overallPercent(progress)
  const left = timeLeft(progress, now)
  const current = STEPS.indexOf(phase)
  const counted = countText(progress)
  return (
    <Card className="tb-opening">
      <p className="tb-opening__eyebrow">Opening</p>
      <h1 className="tb-display tb-opening__folder">{folderName}</h1>
      <ol className="tb-opening__steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="tb-opening__step" data-state={i < current ? 'done' : i === current ? 'current' : 'todo'}
            aria-current={i === current ? 'step' : undefined}>
            <span className="tb-opening__dot" aria-hidden="true">{i < current ? <Check /> : i + 1}</span>
            {PHASE_TITLES[s]}
          </li>
        ))}
      </ol>
      <h2 className="tb-opening__phase">{title}</h2>
      <ProgressBar value={pct} label={`Opening ${folderName}`}
        valueText={pct === null ? `${title}: ${counted}` : `${Math.round(pct)}%, ${title.toLowerCase()}: ${counted}`} />
      <p className="tb-opening__meta">
        <span className="tb-opening__count">{counted}</span>
        {pct !== null && <span>{Math.round(pct)}%</span>}
        {left !== null && <span>{formatTimeLeft(left)} left</span>}
      </p>
      {progress.failures > 0 && (
        <details className="tb-failures">
          <summary>{count(progress.failures)} {progress.failures === 1 ? 'file' : 'files'} could not be read</summary>
          {failures}
        </details>
      )}
    </Card>
  )
}
