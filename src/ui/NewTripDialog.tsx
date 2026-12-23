// Between choosing photos and copying them: what the trip is called, and whether there is room.
import { useEffect, useRef, useState } from 'react'
import { readExif } from '../core/media'
import { spaceFor } from '../platform/copyPhotos'
import { DEFAULT_TRIP_NAME, MAY_BE_CLEARED, freeName, listTrips } from '../platform/trips'
import { Button, Callout, Modal } from './kit'
import { photosText, sizeText } from './sizeText'

interface Props {
  files: File[]
  onMake(name: string): void
  onCancel(): void
  /** Chooses again, as files; left out once that was done. */
  onChooseFiles?(): void
}

/** How many photos are looked at for a place; one that has it is enough. */
const LOOK_AT = 12
async function anyPlace(files: File[]): Promise<boolean> {
  for (const f of files.slice(0, LOOK_AT)) if ((await readExif(f).catch(() => null))?.gps) return true
  return false
}

export function NewTripDialog({ files, onMake, onCancel, onChooseFiles }: Props) {
  const bytes = files.reduce((n, f) => n + f.size, 0)
  const [name, setName] = useState(DEFAULT_TRIP_NAME)
  const typed = useRef(false)
  const [room, setRoom] = useState<Awaited<ReturnType<typeof spaceFor>> | null>(null)
  useEffect(() => {
    let live = true
    void spaceFor(bytes, files.length).then((r) => { if (live) setRoom(r) })
    void listTrips().then((all) => { if (live) setName((n) => (typed.current ? n : freeName(DEFAULT_TRIP_NAME, all.map((t) => t.name)))) }, () => {})
    return () => { live = false }
  }, [bytes]) // eslint-disable-line react-hooks/exhaustive-deps
  const [placeless, setPlaceless] = useState(false)
  useEffect(() => {
    if (!onChooseFiles) { setPlaceless(false); return }
    let live = true
    void anyPlace(files).then((any) => { if (live) setPlaceless(!any) })
    return () => { live = false }
  }, [files, !!onChooseFiles]) // eslint-disable-line react-hooks/exhaustive-deps
  const fits = !room || room.fits
  return (
    <Modal labelledBy="new-trip-title" onClose={onCancel}>
      <h2 id="new-trip-title">Name your trip</h2>
      <form className="tb-newtrip" id="new-trip" onSubmit={(e) => { e.preventDefault(); if (fits) onMake(name) }}>
        <label className="tb-newtrip__name">Name
          <input className="tb-input" value={name} maxLength={60} autoComplete="off" onChange={(e) => { typed.current = true; setName(e.target.value) }} />
        </label>
        <p className="tb-hint">{photosText(files.length)}, {sizeText(bytes)}. They are copied into this browser, at full size for printing, and go nowhere else.</p>
        {fits
          ? <p className="tb-hint">{MAY_BE_CLEARED}</p>
          : <Callout tone="error">These photos need {sizeText(room!.needed)}, and this browser has room for {sizeText(room!.free ?? 0)}. Choose fewer, or free some space on this device.</Callout>}
        {placeless && (
          <Callout tone="info">
            <p>These photos came without the places they were taken at, which the route map and place names need. Your phone may keep them when photos are chosen as files.</p>
            <Button size="sm" onClick={onChooseFiles}>Choose them as files instead</Button>
          </Callout>
        )}
      </form>
      <div className="tb-dialog-actions">
        <Button onClick={onCancel}>Cancel</Button>
        {fits && <Button variant="primary" type="submit" form="new-trip">Make this trip</Button>}
      </div>
    </Modal>
  )
}
