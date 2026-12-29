// The start screen's list of trips whose photos the browser keeps.
import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, Trash2 } from 'lucide-react'
import { copyWhen } from '../core/backup'
import { MAY_BE_CLEARED, deleteTrip, lastChanged, listTrips, sweepPhotos, type DeviceTrip } from '../platform/trips'
import { ConfirmDialog } from './ConfirmDialog'
import { Button, Callout, Card } from './kit'
import { photosText, sizeText } from './sizeText'

type Row = DeviceTrip & { changed: string }

export function TripsList({ onContinue, onCount, onEmptied }: { onContinue(t: DeviceTrip): void; /** Told how many there are. */ onCount?(n: number): void; /** The last one was deleted, and the focus has nowhere to go here. */ onEmptied?(): void }) {
  const [rows, setRows] = useState<Row[]>([])
  const [asking, setAsking] = useState<Row | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [unread, setUnread] = useState(false)
  const live = useRef(true)
  const title = useRef<HTMLHeadingElement>(null), asker = useRef<HTMLElement | null>(null)
  const load = useCallback(async () => {
    try {
      const all = await listTrips()
      const next = await Promise.all(all.map(async (t) => ({ ...t, changed: await lastChanged(t) })))
      if (live.current) { setRows(next); onCount?.(next.length); setUnread(false) }
    } catch (e) {
      // A browser that keeps nothing (a private window) has none to list; any other failure must not look like that.
      if (live.current) setUnread(typeof indexedDB !== 'undefined' || !(e instanceof ReferenceError) ? !(e instanceof DOMException && e.name === 'SecurityError') : false)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { live.current = true; void load().then(sweepPhotos).catch(() => {}); return () => { live.current = false } }, [load])

  // Once the last trip is gone, unless something else was gone to meanwhile.
  const emptied = useRef(false)
  useEffect(() => {
    if (!emptied.current) return
    emptied.current = false
    const at = document.activeElement
    if (!rows.length && !error && (!at || at === document.body)) onEmptied?.()
  }, [rows, error]) // eslint-disable-line react-hooks/exhaustive-deps

  async function remove(t: Row) {
    setAsking(null)
    title.current?.focus() // its button goes with it
    try { await deleteTrip(t.id); setError(null) } catch (e) { setError(`"${t.name}" could not be deleted: ${e instanceof Error ? e.message : String(e)}`) }
    emptied.current = true
    await load()
  }

  if (unread) {
    return (
      <section className="tb-trips">
        <Callout tone="error">
          <p>The trips kept on this device could not be read just now. They may well be there.</p>
          <Button size="sm" onClick={() => void load()}>Try again</Button>
        </Callout>
      </section>
    )
  }
  if (!rows.length && !error) return null
  return (
    <section aria-labelledby="trips-title" className="tb-trips">
      <Card>
        <h2 ref={title} tabIndex={-1} id="trips-title">Trips on this device</h2>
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
              <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Delete ${t.name}`} className="tb-crew__remove" onClick={(e) => { asker.current = e.currentTarget; setAsking(t) }}>Delete</Button>
            </li>
          ))}
        </ul>
        <p className="tb-hint">{MAY_BE_CLEARED}</p>
      </Card>
      {asking && (
        <ConfirmDialog title={`Delete "${asking.name}"?`} confirmLabel="Delete trip" onCancel={() => { setAsking(null); asker.current?.focus() }} onConfirm={() => void remove(asking)}
          message={`This deletes the copies of its ${photosText(asking.photos.length)}, its book, uploaded stickers and earlier versions from this browser. It cannot be undone. Your own photos stay where they are.`} />
      )}
    </section>
  )
}
