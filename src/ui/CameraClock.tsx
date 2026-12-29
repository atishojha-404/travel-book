// One camera under "Camera clocks": the correction of its clock in hours and minutes, or, when its date was wrong, worked
// out from the day one of its photos was really taken.
import { useEffect, useRef, useState } from 'react'
import { shortDate } from '../core/dates'
import { dayOf, formatOffset, parseOffset, type MediaItem } from '../core/media'
import { setCameraOffset } from '../core/ops'
import { cameraLabel } from '../core/whose'
import { Button } from './kit'
import { useBook } from './useBook'

const DAY_MS = 86_400_000

/** `items`: the photos to choose from, of every camera. */
export function CameraClock({ camera, items }: { camera: string; items: readonly MediaItem[] }) {
  const { book, apply } = useBook()
  const stored = book.cameraOffsetsMin[camera] ?? 0, label = cameraLabel(camera, book.folders)
  const [text, setText] = useState(formatOffset(stored))
  const [bad, setBad] = useState(false)
  useEffect(() => { setText(formatOffset(stored)); setBad(false) }, [stored])
  function commit() {
    const m = parseOffset(text)
    if (m === null) { setBad(true); return }
    setBad(false)
    apply(setCameraOffset(camera, m))
    setText(formatOffset(m))
  }
  const [asking, setAsking] = useState(false)
  const opener = useRef<HTMLButtonElement>(null), wasAsking = useRef(false)
  useEffect(() => { if (wasAsking.current && !asking) opener.current?.focus(); wasAsking.current = asking }, [asking])
  // The first of its photos, which has a date of its own.
  const first = items.reduce<{ day: string; item: MediaItem } | null>((best, item) => {
    if (item.camera !== camera || !item.takenAt || (best && item.takenAt >= best.item.takenAt!)) return best
    const day = dayOf(item, book.cameraOffsetsMin)
    return day === null ? best : { day, item }
  }, null)
  return (
    <>
      <div className="tb-row tb-pick__clock">
        <label className="tb-pick__field">{label}{' '}
          <input className="tb-input tb-pick__offset" aria-label={`Clock offset for ${label}`} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') commit() }} aria-invalid={bad} />
        </label>
        {first && !asking && <Button ref={opener} size="sm" variant="ghost" aria-label={`Wrong date? ${label}`} onClick={() => setAsking(true)}>Wrong date?</Button>}
        {bad && <span role="alert" className="tb-pick__error">Use hours:minutes, like +1:30 or -0:45</span>}
      </div>
      {first && asking && <WrongDate photo={first.item.relPath.slice(first.item.relPath.lastIndexOf('/') + 1)} day={first.day} onClose={() => setAsking(false)}
        onDay={(day) => { apply(setCameraOffset(camera, stored + Math.round((Date.parse(day) - Date.parse(first.day)) / DAY_MS) * 24 * 60)); setAsking(false) }} />}
    </>
  )
}

function WrongDate({ photo, day, onDay, onClose }: { photo: string; day: string; onDay(day: string): void; onClose(): void }) {
  const [on, setOn] = useState(''), [missing, setMissing] = useState(false)
  return (
    <form className="tb-pick__wrong" onSubmit={(e) => { e.preventDefault(); if (/^\d{4}-\d{2}-\d{2}$/.test(on)) onDay(on); else setMissing(true) }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <label>Its photo &quot;{photo}&quot; says {shortDate(day)}. When was it taken?
        <input type="date" className="tb-input" autoFocus value={on} min="1950-01-01" max="2099-12-31" aria-invalid={missing} onChange={(e) => { setOn(e.target.value); setMissing(false) }} />
      </label>
      {missing && <span role="alert" className="tb-pick__error">Choose a date first.</span>}
      <div className="tb-row">
        <Button size="sm" variant="primary" type="submit">Use this date</Button>
        <Button size="sm" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  )
}
