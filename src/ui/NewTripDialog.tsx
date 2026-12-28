// Between choosing photos and copying them: what the trip is called, which folders of a zip to take, and whether there is
// room. Also for adding from a zip to a trip that is open, which has a name.
import { useEffect, useMemo, useRef, useState } from 'react'
import { readExif } from '../core/media'
import { spaceFor, stillToCome } from '../platform/copyPhotos'
import { canPickFolder } from '../platform/folder'
import type { Incoming, Taken, Zips } from '../platform/incoming'
import { DEFAULT_TRIP_NAME, MAY_BE_CLEARED, freeName, listTrips } from '../platform/trips'
import { Button, Callout, Modal } from './kit'
import { photosText, sizeText } from './sizeText'

interface Props {
  /** The photos chosen, or the zips they are in. */
  files: File[] | Zips
  /** Into the trip that is open. */
  adding?: boolean
  /** What that trip has already. */
  here?: readonly { size: number }[]
  /** What was given with them and does not come along, in words. */
  notes?: readonly string[]
  /** What was typed before, when files were added to those chosen. */
  named?: string | null
  onName?(name: string): void
  onMake(name: string, photos: readonly (File | Incoming)[], taken?: Taken): void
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
/** From here on a second copy of the photos is worth sparing. */
const A_LOT = 1e9

const wereTaken = (n: number) => `${photosText(n)} of this trip ${n === 1 ? 'was' : 'were'} taken`
const NONE: readonly { size: number }[] = [], NO_NOTES: readonly string[] = []

export function NewTripDialog({ files, adding, here = NONE, notes = NO_NOTES, named, onName, onMake, onCancel, onChooseFiles }: Props) {
  const zips = Array.isArray(files) ? null : files
  const [folders, setFolders] = useState<ReadonlySet<string>>(() => new Set(zips?.folders.filter((f) => !f.year).map((f) => f.key)))
  const taken = useMemo(() => (Array.isArray(files) ? undefined : files.take([...folders])), [files, folders])
  const photos: readonly (File | Incoming)[] = Array.isArray(files) ? files : taken!.photos
  const bytes = photos.reduce((n, f) => n + f.size, 0)
  // Those the trip has already take no more room.
  const coming = useMemo(() => stillToCome(photos, here), [photos, here]), more = coming.reduce((n, f) => n + f.size, 0)
  const offered = zips?.name ?? DEFAULT_TRIP_NAME
  const [name, setName] = useState(named ?? offered)
  const typed = useRef(named != null)
  const [room, setRoom] = useState<Awaited<ReturnType<typeof spaceFor>> | null>(null)
  useEffect(() => {
    let live = true
    void spaceFor(more, coming.length).then((r) => { if (live) setRoom(r) })
    void listTrips().then((all) => { if (live) setName((n) => (typed.current ? n : freeName(offered, all.map((t) => t.name)))) }, () => {})
    return () => { live = false }
  }, [more, coming.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const [placeless, setPlaceless] = useState(false)
  useEffect(() => {
    if (!onChooseFiles || !Array.isArray(files)) { setPlaceless(false); return }
    let live = true
    void anyPlace(files).then((any) => { if (live) setPlaceless(!any) })
    return () => { live = false }
  }, [files, !!onChooseFiles]) // eslint-disable-line react-hooks/exhaustive-deps
  // Adding goes on while the photos themselves may fit: should they not, what came is kept and the rest is named.
  const fits = !room || room.fits || (!!adding && room.could), tells = adding && taken ? taken.tells.length : 0
  // The zip may be of use to the photos that are here without any new one.
  const useful = tells > 0 || (!!adding && !!taken?.pairs.length), ready = fits && (photos.length > 0 || useful)
  function toggle(key: string) {
    const next = new Set(folders)
    if (!next.delete(key)) next.add(key)
    setFolders(next)
  }
  const nothing = folders.size ? 'There are no new photos to add' : 'No folder is chosen'
  const without = useful ? `${nothing}, but the zip says ${tells ? `when or where ${wereTaken(tells)}` : 'which photos of this trip are edited copies of others'}. You can use just that.`
    : adding && folders.size ? 'There is nothing in it that this trip has not got.' : 'Choose at least one folder.'
  return (
    <Modal labelledBy="new-trip-title" onClose={onCancel}>
      <h2 id="new-trip-title">{adding ? 'Add from a zip' : 'Name your trip'}</h2>
      <form className="tb-newtrip" id="new-trip" onSubmit={(e) => { e.preventDefault(); if (ready) onMake(name, photos, taken) }}>
        {!adding && (
          <label className="tb-newtrip__name">Name
            <input className="tb-input" value={name} maxLength={60} autoComplete="off" onChange={(e) => { typed.current = true; setName(e.target.value); onName?.(e.target.value) }} />
          </label>
        )}
        {zips && zips.problems.length > 0 && <Callout tone="warning">{zips.problems.map((p) => <p key={p}>{p}</p>)}{zips.parts && !adding && <p>You can also add it later, with Add from a zip on Pick.</p>}</Callout>}
        {[...(zips?.notes ?? []), ...notes].map((n) => <Callout key={n} tone="info">{n}</Callout>)}
        {zips && (zips.folders.length > 1 || (zips.folders.length > 0 && tells > 0)) && (
          <fieldset className="tb-newtrip__folders">
            <legend>{zips.zipped ? 'Which folders of the zip?' : 'Which folders?'}</legend>
            {zips.folders.map((f) => (
              <label key={f.key} className="tb-newtrip__folder">
                <input type="checkbox" checked={folders.has(f.key)} onChange={() => toggle(f.key)} />
                <span>{f.name || 'Not in a folder'} <span className="tb-hint">{photosText(f.photos)}, {sizeText(f.bytes)}</span></span>
              </label>
            ))}
            {zips.folders.some((f) => f.year) && <p className="tb-hint">{zips.folders.some((f) => f.year && f.again) ? 'A folder of a whole year holds photos of your albums again. Photos that are the same are used once.' : 'A folder of a whole year holds all photos of that year, not only of your trip.'}</p>}
          </fieldset>
        )}
        <p className="tb-hint">{photos.length ? `${photosText(photos.length)}, ${sizeText(bytes)}. They are copied ${zips?.zipped ? 'out of the zip ' : ''}into this browser, at full size for printing, and go nowhere else.${tells ? ` The zip also says when or where ${wereTaken(tells)}.` : ''}` : without}</p>
        {fits
          ? !adding && <p className="tb-hint">{MAY_BE_CLEARED}</p>
          : <Callout tone="error">These photos need {sizeText(room!.needed)}, and this browser has room for {sizeText(room!.free ?? 0)}. Choose fewer, or free some space on this device.</Callout>}
        {room && !room.fits && fits && <Callout tone="warning">There is little room left on this device. If it runs out, what was copied is kept, and you are told what is lacking.</Callout>}
        {zips?.zipped && !adding && (!fits || bytes > A_LOT) && canPickFolder() && <Callout tone="info">For this many photos you can also unpack the zip and press Open trip folder: then nothing is copied.</Callout>}
        {placeless && (
          <Callout tone="info">
            <p>These photos came without the places they were taken at, which the route map and place names need. Your phone may keep them when photos are chosen as files.</p>
            <Button size="sm" onClick={onChooseFiles}>Choose them as files instead</Button>
          </Callout>
        )}
      </form>
      <div className="tb-dialog-actions">
        <Button onClick={onCancel}>Cancel</Button>
        {fits && <Button variant="primary" type="submit" form="new-trip" disabled={!ready}>{!adding ? 'Make this trip' : photos.length || !useful ? 'Add these photos' : tells ? 'Use the dates and places' : 'Use that'}</Button>}
      </div>
    </Modal>
  )
}
