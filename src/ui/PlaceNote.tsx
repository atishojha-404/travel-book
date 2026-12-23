// Said once of a trip kept in the browser: phones often take the place out of a photo when a page is given it.
import { useEffect, useState } from 'react'
import { MapPinOff, X } from 'lucide-react'
import type { MediaItem } from '../core/media'
import { getTrip, updateTrip } from '../platform/trips'
import { IconButton } from './kit'

export function PlaceNote({ tripId, items, done }: { tripId: string; items: MediaItem[]; /** All photos have been read. */ done: boolean }) {
  const [seen, setSeen] = useState(true) // until the trip says otherwise
  useEffect(() => { let live = true; void getTrip(tripId).then((t) => { if (live) setSeen(!t || !!t.placeNoteSeen) }, () => {}); return () => { live = false } }, [tripId])
  if (seen || !done || !items.length || items.some((i) => i.gps)) return null
  return (
    <div className="tb-notice tb-notice--inline">
      <MapPinOff className="tb-icon" aria-hidden="true" />
      <p>These photos came without the places they were taken at, so the book has no route map or place names.</p>
      <IconButton size="sm" label="Close the note about places" icon={<X />} onClick={() => { setSeen(true); void updateTrip(tripId, { placeNoteSeen: true }).catch(() => {}) }} />
    </div>
  )
}
