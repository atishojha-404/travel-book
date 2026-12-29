// Said of a trip whose photos were not all copied: how to go on from there.
import { useEffect, useState } from 'react'
import { TriangleAlert, X } from 'lucide-react'
import type { PersonFolder } from '../core/model'
import { getTrip, updateTrip, type DeviceTrip } from '../platform/trips'
import { IconButton } from './kit'

/** `photos`: how many the trip has now, as adding some may have completed it. `folders`: whose photos are where. */
export function PartNote({ tripId, photos, folders }: { tripId: string; photos: number; folders?: readonly PersonFolder[] }) {
  const [part, setPart] = useState<DeviceTrip['incomplete'] | null>(null)
  useEffect(() => { let live = true; void getTrip(tripId).then((t) => { if (live) setPart(t?.incomplete ?? null) }, () => {}); return () => { live = false } }, [tripId, photos])
  if (!part) return null
  const well = () => { setPart(null); void updateTrip(tripId, ({ incomplete: _, ...t }) => t).catch(() => {}) }
  const { into } = part, person = into?.length === 1 && folders?.find((f) => f.path === into[0])
  const how = person ? `Press Add someone's photos, choose the name ${person.name} and then the photos again`
    : into ? 'Choose them again the way you added them' : part.zip ? 'Press Add from a zip and choose it again' : 'Press Add photos and choose them again'
  return (
    <div className="tb-notice">
      <TriangleAlert className="tb-icon" aria-hidden="true" />
      <p>Not all photos of this trip were copied. {how}: those already here are skipped.</p>
      <IconButton size="sm" label="Close: these are all I want" icon={<X />} onClick={well} />
    </div>
  )
}
