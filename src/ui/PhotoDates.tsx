// Putting photos without a date of their own on a day (Pick screen): selecting them by mouse, touch or keyboard, the
// bar with the days, and the marks that tell a date from the file name or Google Photos and one set by hand from a camera's.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { CalendarArrowDown, CalendarCheck, CalendarPlus, CalendarSearch, X } from 'lucide-react'
import { isRealDay, shortDate } from '../core/dates'
import { groupByDay, type MediaItem } from '../core/media'
import type { Book } from '../core/model'
import { datedItems, setPhotoDays, tomorrow } from '../core/photoDates'
import { MIN_SET_DAY } from '../core/serialize'
import { Button, IconButton } from './kit'
import { guardPress } from './pressGuard'
import { useBook } from './useBook'

type Day = ReturnType<typeof groupByDay>[number]
type From = NonNullable<MediaItem['dated']>['from']

export const DATE_WORDS: Record<From, string> = { name: 'Date from the file name', google: 'Date from Google Photos', hand: 'Date set by you' }
const MARK = { name: CalendarSearch, google: CalendarArrowDown, hand: CalendarCheck }
const NONE: MediaItem[] = []
const photos = (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`
const noDate = (n: number, still = '') => `${photos(n)} ${still}${n === 1 ? 'has' : 'have'} no date`

export type PhotoDates = ReturnType<typeof usePhotoDates>

/** The selection among the photos whose date can be set: those without one, and those dated by name or by hand. */
export function usePhotoDates(items: MediaItem[], days: Day[]) {
  const { book, apply } = useBook()
  const undated = days.find((d) => d.date === 'undated')?.items ?? NONE
  const settable = useMemo(() => new Map(days.flatMap((d) => d.items.filter((i) => !i.takenAt).map((i) => [i.id, i] as const))), [days])
  const order = useMemo(() => [...settable.keys()], [settable])

  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  // An undo can give a photo that was selected its date back from nowhere, or a new scan take it away.
  const selected = useMemo(() => new Set([...chosen].filter((id) => settable.has(id))), [chosen, settable])
  // Where a range starts, and what was selected besides it.
  const range = useRef<{ from: string; base: ReadonlySet<string> } | null>(null)
  const [rangeNext, setRangeNext] = useState(false)
  // The one No date tile in the tab order; the grid keeps its row rendered.
  const [last, setLast] = useState<string | null>(null)
  const active = last !== null && undated.some((i) => i.id === last) ? last : undated[0]?.id ?? null
  const cols = useRef(1)
  const [said, setSaid] = useState('')
  const [note, setNote] = useState<{ text: string; book: Book } | null>(null)

  const textRef = useRef<HTMLParagraphElement>(null)
  const focusNext = useRef<string | 'text' | null>(null)
  useEffect(() => {
    const to = focusNext.current
    if (to === null) return
    focusNext.current = null
    if (to === 'text') { textRef.current?.focus(); return }
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-date-tile]'))) if (el.dataset.dateTile === to) { el.focus(); return }
  })
  function focusTile(id: string) { focusNext.current = id; setLast(id) }

  function select(next: ReadonlySet<string>) {
    setChosen(next)
    setSaid(next.size ? `${photos(next.size)} selected` : 'No photos selected')
  }
  function toggle(id: string) {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    range.current = { from: id, base: next }
    select(next)
  }
  /** Selects from where the range starts to `id`, instead of the range before. */
  function extend(id: string, from = range.current?.from ?? id) {
    if (!range.current || !settable.has(range.current.from)) range.current = { from, base: selected }
    const a = order.indexOf(range.current.from), b = order.indexOf(id)
    select(new Set([...[...range.current.base].filter((x) => settable.has(x)), ...order.slice(Math.min(a, b), Math.max(a, b) + 1)]))
  }
  function clear() { range.current = null; setRangeNext(false); select(new Set()) }
  const allSelected = undated.length > 0 && undated.every((i) => selected.has(i.id))
  function selectAll(on = !allSelected) {
    range.current = null
    const next = new Set(selected)
    for (const i of undated) if (on) next.add(i.id); else next.delete(i.id)
    select(next)
  }

  function press(id: string, e: MouseEvent) {
    // The bar comes up with the first one, perhaps right under the finger.
    if (!selected.size && e.detail) guardPress(e)
    setLast(id)
    if (e.shiftKey || rangeNext) { setRangeNext(false); extend(id) } else toggle(id)
  }
  function onKeyDown(id: string, e: KeyboardEvent) {
    const at = undated.findIndex((i) => i.id === id)
    if (e.key === 'Escape' && selected.size) { e.preventDefault(); clear(); return }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll(true); return }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.shiftKey && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); extend(id); return }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols.current, ArrowDown: cols.current, Home: -at, End: undated.length - 1 - at }[e.key]
    if (step === undefined || at < 0) return
    e.preventDefault()
    const to = undated[Math.min(undated.length - 1, Math.max(0, at + step))].id
    if (to === id) return
    focusTile(to)
    if (e.shiftKey) extend(to, id)
  }
  /** Firefox presses a button on Space's key up, whatever the key down did. */
  function onKeyUp(e: KeyboardEvent) { if (e.shiftKey && e.key === ' ') e.preventDefault() }

  /** Gives the selected photos `to(photo)` as their day, says what happened (`what` gets the days after it), and moves on. */
  function put(to: (i: MediaItem) => string | null | undefined, ids: string[], what: (after: Day[]) => string, still = true) {
    const op = setPhotoDays(new Map(ids.map((id) => [id, to(settable.get(id)!)])), new Set(items.flatMap((i) => (i.google ? [i.id] : []))))
    const next = op(book)
    const after = groupByDay(datedItems(items, next), next.cameraOffsetsMin)
    const left = after.find((d) => d.date === 'undated')?.items.map((i) => i.id) ?? []
    apply((b) => (b === book ? next : op(b)))
    const text = `${what(after)} ${left.length ? `${noDate(left.length, still ? 'still ' : '')}.` : 'Every photo has a day.'}`
    setNote({ text, book: next })
    setChosen(new Set()); range.current = null; setRangeNext(false)
    setSaid(text)
    // The pressed button is gone: on to the next photo without a date, or to the words when there is none.
    const rest = new Set(left)
    const next1 = order.slice(Math.max(0, order.indexOf(ids[0]))).find((id) => rest.has(id)) ?? order.find((id) => rest.has(id)) // one that is shown
    if (next1 === undefined) focusNext.current = 'text'
    else focusTile(next1)
  }
  const ids = order.filter((id) => selected.has(id))
  const named = ids.filter((id) => { const i = settable.get(id)!; return i.nameDay && i.dated?.from !== (i.dayFrom ?? 'name') })
  const googles = named.filter((id) => settable.get(id)!.dayFrom).length
  const putOn = (day: string) => put(() => day, ids, (after) => `${photos(ids.length)} put on Day ${after.find((d) => d.date === day)?.day} · ${shortDate(day)} and picked.`)
  const useNames = () => put((i) => (i.nameCounts ? undefined : i.nameDay), named, () =>
    `${photos(named.length)} put on the ${named.length === 1 ? 'day' : 'days'} ${googles === named.length ? 'Google Photos has' : googles ? 'they came with' : named.length === 1 ? 'in its name' : 'in their names'} and picked.`)
  const dated = ids.filter((id) => settable.get(id)!.dated)
  const takeAway = () => put(() => null, dated, () => `Date taken away from ${photos(dated.length)}.`, false)
  /** A photo unpicked, whose day only its being picked let count, goes to those without one: the focus follows it there. Whether it does. */
  function unpicked(i: MediaItem): boolean {
    if (!i.dated || i.dated.from === 'hand' || i.nameCounts) return false
    setSaid(`${i.relPath} is not picked now and has no date; ${i.dayFrom ? 'Google Photos' : 'its name'} says ${shortDate(i.dated.day)}`)
    focusTile(i.id)
    return true
  }

  const count = (from: From) => { let n = 0; for (const i of settable.values()) if (i.dated?.from === from) n++; return n }
  return {
    settable: settable.size, undated: undated.length, counts: { name: count('name'), google: count('google'), hand: count('hand') }, text: note?.book === book ? note.text : null, said,
    selected, active, cols, textRef, allSelected, rangeNext, setRangeNext, press, onKeyDown, onKeyUp, selectAll, clear,
    start: () => { if (active) focusTile(active) },
    names: named.length, googles, dated: dated.length > 0, unpicked, putOn, useNames, takeAway,
  }
}

/** How many photos have no date and the way to them, and what the marks mean. Nothing when every photo has its own date. */
export function DatesStrip({ dates }: { dates: PhotoDates }) {
  if (!dates.settable) return null
  return (
    <div data-testid="dates" className="tb-dates">
      <p ref={dates.textRef} tabIndex={-1} data-testid="dates-text" className="tb-dates__text">
        {dates.text ?? (dates.undated ? noDate(dates.undated) : 'Every photo has a day.')}
      </p>
      {dates.undated > 0 && <Button size="sm" icon={<CalendarPlus />} onClick={(e) => { guardPress(e, { keyTwice: true }); dates.start() }}>{dates.undated === 1 ? 'Put it on a day' : 'Put them on a day'}</Button>}
      {(['name', 'google', 'hand'] as const).map((from) => {
        const Icon = MARK[from]
        return dates.counts[from] > 0 && (
          <span key={from} className="tb-dates__legend"><Icon className="tb-icon" aria-hidden="true" /> {DATE_WORDS[from]} ({dates.counts[from]})</span>
        )
      })}
      <span role="status" data-testid="dates-said" className="tb-sr-only">{dates.said}</span>
    </div>
  )
}

/** The mark on a photo that is not dated by its camera; pressing it selects the photo, to change its date. */
export function DateMark({ item, dates }: { item: MediaItem; dates: PhotoDates }) {
  if (!item.dated) return null
  const Icon = MARK[item.dated.from], words = DATE_WORDS[item.dated.from]
  return (
    <button type="button" className="tb-dates__mark" aria-pressed={dates.selected.has(item.id)} title={`${words}. Press to change it.`}
      aria-label={`Change the date of ${item.relPath} (${words.toLowerCase()})`} onClick={(e) => dates.press(item.id, e)}>
      <Icon className="tb-icon" aria-hidden="true" />
    </button>
  )
}

const OTHER = 'other'

/** What to do with the selected photos; there while any is selected. */
export function DateBar({ dates, days }: { dates: PhotoDates; days: Day[] }) {
  const trip = days.filter((d) => d.date !== 'undated')
  const [choice, setChoice] = useState('')
  const [other, setOther] = useState<string | null>(null)
  const max = tomorrow()
  // A day that is no longer one of the trip's is chosen anew.
  const day = !trip.length || choice === OTHER ? OTHER : trip.some((d) => d.date === choice) ? choice : ''
  // Another date starts at the trip's last day; `other` is null until it is changed.
  const date = day === OTHER ? other ?? trip.at(-1)?.date ?? '' : day
  const ok = isRealDay(date) && date >= MIN_SET_DAY && (date <= max || day !== OTHER)
  const open = dates.selected.size > 0
  // The bar takes its room from the grid: keep the photo just pressed in view.
  useEffect(() => {
    const el = document.activeElement
    if (open && el?.closest('[data-testid="photo-grid"]')) el.scrollIntoView?.({ block: 'nearest' })
  }, [open])
  if (!open) return null
  /** The bar goes with the press, on a phone "Build book" takes its place, and the focus moves to a photo: a second press is for none of them. */
  const last = (act: () => void) => (e: MouseEvent) => { guardPress(e, { keyTwice: true }); act() }
  return (
    <div role="region" aria-label="Dates for the selected photos" data-testid="date-bar" className="tb-card tb-datebar"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); dates.clear(); dates.start() } }}>
      <strong data-selected className="tb-datebar__count">{dates.selected.size} selected</strong>
      <IconButton size="sm" label="Clear the selection" icon={<X />} onClick={last(() => { dates.clear(); dates.start() })} />
      <Button size="sm" variant="ghost" aria-pressed={dates.rangeNext} title="Then press another photo: all from the last one you pressed to it are selected"
        className="tb-datebar__range" onClick={() => dates.setRangeNext(!dates.rangeNext)}>Select a range</Button>
      {dates.rangeNext && <span className="tb-why">Now tap another photo: all up to it are selected</span>}
      <span className="tb-datebar__put">
        <label className="tb-pick__field">Put on
          <select className="tb-select" value={day} onChange={(e) => { setChoice(e.target.value); setOther(null) }}>
            {trip.length > 0 && <option value="" disabled>Choose a day…</option>}
            {trip.map((d) => <option key={d.date} value={d.date}>Day {d.day} · {shortDate(d.date)}</option>)}
            <option value={OTHER}>Another date…</option>
          </select>
        </label>
        {day === OTHER && <input type="date" className="tb-input" aria-label="Date" min={MIN_SET_DAY} max={max} value={date} onChange={(e) => setOther(e.target.value)} />}
        <Button size="sm" variant="primary" disabled={!ok} onClick={last(() => dates.putOn(date))}>Put on this day</Button>
      </span>
      {dates.names > 0 && <Button size="sm" onClick={last(dates.useNames)}>{!dates.googles ? (dates.names === 1 ? 'Use the date in the name' : 'Use the dates in the names') : dates.googles === dates.names ? `Use the ${dates.names === 1 ? 'date' : 'dates'} from Google Photos` : 'Use the dates they came with'}</Button>}
      {dates.dated && <Button size="sm" onClick={last(dates.takeAway)}>Take the date away</Button>}
    </div>
  )
}
