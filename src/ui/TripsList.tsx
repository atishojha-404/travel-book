// The start screen's list of trips whose photos the browser keeps.
import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Trash2 } from 'lucide-react'
import { copyWhen } from '../core/backup'
import { MAY_BE_CLEARED, deleteTrip, lastChanged, listTrips, type DeviceTrip } from '../platform/trips'
import { ConfirmDialog } from './ConfirmDialog'
import { Button, Callout, Card } from './kit'
import { photosText, sizeText } from './sizeText'

type Row = DeviceTrip & { changed: string }

export function TripsList({ onContinue }: { onContinue(t: DeviceTrip): void }) {
  const [rows, setRows] = useState<Row[]>([])
  const [asking, setAsking] = useState<Row | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    // A browser that keeps nothing (a private window) has none to list.
    const all = await listTrips().catch(() => [])
    return Promise.all(all.map(async (t) => ({ ...t, changed: await lastChanged(t) })))
  }, [])
  useEffect(() => { let live = true; void load().then((r) => { if (live) setRows(r) }); return () => { live = false } }, [load])

  async function remove(t: Row) {
    setAsking(null)
    try { await deleteTrip(t.id); setError(null) } catch (e) { setError(`"${t.name}" could not be deleted: ${e instanceof Error ? e.message : String(e)}`) }
    setRows(await load())
  }

  if (!rows.length && !error) return null
  return (
    <section aria-labelledby="trips-title" className="tb-trips">
      <Card>
        <h2 id="trips-title">Trips on this device</h2>
        {error && <Callout tone="error">{error}</Callout>}
        <ul className="tb-trips__list">
          {rows.map((t) => (
            <li key={t.id} aria-label={t.name} className="tb-trips__row">
              <span className="tb-trips__what">
                <strong>{t.name}</strong>
                <span className="tb-hint">{photosText(t.photos.length)} · {sizeText(t.photos.reduce((n, p) => n + p.size, 0))}</span>
                <span className="tb-hint">Changed {copyWhen(t.changed)}</span>
                {t.incomplete && <span className="tb-trips__part">Not all photos were copied</span>}
              </span>
              <Button size="sm" variant="primary" icon={<BookOpen />} aria-label={`Continue ${t.name}`} onClick={() => onContinue(t)}>Continue</Button>
              <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Delete ${t.name}`} className="tb-crew__remove" onClick={() => setAsking(t)}>Delete</Button>
            </li>
          ))}
        </ul>
        <p className="tb-hint">{MAY_BE_CLEARED}</p>
      </Card>
      {asking && (
        <ConfirmDialog title={`Delete "${asking.name}"?`} confirmLabel="Delete trip" onCancel={() => setAsking(null)} onConfirm={() => void remove(asking)}
          message={`This deletes the copies of its ${photosText(asking.photos.length)}, its book, uploaded stickers and earlier versions from this browser. It cannot be undone. Your own photos stay where they are.`} />
      )}
    </section>
  )
}
