// Between choosing photos and copying them: what the trip is called, and whether there is room.
import { useEffect, useState } from 'react'
import { spaceFor } from '../platform/copyPhotos'
import { DEFAULT_TRIP_NAME, MAY_BE_CLEARED, freeName, listTrips } from '../platform/trips'
import { Button, Callout, Modal } from './kit'
import { photosText, sizeText } from './sizeText'

interface Props {
  files: File[]
  onMake(name: string): void
  onCancel(): void
}

export function NewTripDialog({ files, onMake, onCancel }: Props) {
  const bytes = files.reduce((n, f) => n + f.size, 0)
  const [name, setName] = useState(DEFAULT_TRIP_NAME)
  const [typed, setTyped] = useState(false)
  const [room, setRoom] = useState<Awaited<ReturnType<typeof spaceFor>> | null>(null)
  useEffect(() => {
    let live = true
    void spaceFor(bytes).then((r) => { if (live) setRoom(r) })
    void listTrips().then((all) => { if (live) setName((n) => (typed ? n : freeName(DEFAULT_TRIP_NAME, all.map((t) => t.name)))) }, () => {})
    return () => { live = false }
  }, [bytes]) // eslint-disable-line react-hooks/exhaustive-deps
  const fits = !room || room.fits
  return (
    <Modal labelledBy="new-trip-title" onClose={onCancel}>
      <h2 id="new-trip-title">Name your trip</h2>
      <form className="tb-newtrip" id="new-trip" onSubmit={(e) => { e.preventDefault(); if (fits) onMake(name) }}>
        <label className="tb-newtrip__name">Name
          <input className="tb-input" value={name} maxLength={60} autoComplete="off" onChange={(e) => { setTyped(true); setName(e.target.value) }} />
        </label>
        <p className="tb-hint">{photosText(files.length)}, {sizeText(bytes)}. They are copied into this browser, at full size for printing, and go nowhere else.</p>
        {fits
          ? <p className="tb-hint">{MAY_BE_CLEARED}</p>
          : <Callout tone="error">These photos need {sizeText(room!.needed)}, and this browser has room for {sizeText(room!.free ?? 0)}. Choose fewer, or free some space on this device.</Callout>}
      </form>
      <div className="tb-dialog-actions">
        <Button onClick={onCancel}>Cancel</Button>
        {fits && <Button variant="primary" type="submit" form="new-trip">Make this trip</Button>}
      </div>
    </Modal>
  )
}
