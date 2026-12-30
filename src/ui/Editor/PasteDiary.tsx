// Pasting in a diary (docs/superpowers/specs/2026-12-30-paste-diary-design.md): the words go into a box, then their parts
// are shown with the day each goes to, and only then added. What was pasted and chosen is kept outside it (`draft`),
// so that closing the window, by a stray click too, loses nothing.
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type MouseEvent, type RefObject } from 'react'
import { FileText } from 'lucide-react'
import { FULL_MONTHS, MONTHS } from '../../core/dates'
import { faintLine, partDate, placeParts, tripDays, type Placed, type Why } from '../../core/diaryDays'
import { langOf, type LangId } from '../../core/lang'
import type { MediaItem } from '../../core/media'
import type { Book } from '../../core/model'
import { MAX_DIARY_CHARS, MAX_PARTS, paragraphsOf, splitDiary, type DiaryPart, type Split } from '../../core/pasteDiary'
import { addWriting, type WritingPart } from '../../core/prompts'
import { LIMITS } from '../../core/serialize'
import { Button, Modal } from '../kit'
import { loadWritingFonts, writingMeasure } from '../measureWriting'
import { guardPress } from '../pressGuard'
import { useTouch } from '../touch'
import { readTextFile } from '../readTextFile'
import { useKeyboardInset } from '../useKeyboardInset'

/** Where a part goes: a day's number, or not into the book. */
type Goes = number | 'out'

/** What was pasted, and everything chosen about it. */
export interface DiaryDraft {
  text: string
  step: 'paste' | 'check'
  /** The text the choices below are about. */
  read: string
  join: boolean
  dayFirst?: boolean
  countsAll?: boolean
  joinedParts: ReadonlySet<string>
  cutAt: ReadonlySet<string>
  /** Days chosen by hand, by part; `used`: the answers they were added as. */
  days: ReadonlyMap<string, { to: Goes; used?: string[] }>
  /** The answers (their ids) that each part was ever added as: while one is in the book, so is the part, whatever it says by now. */
  added: ReadonlyMap<string, string[]>
  /** The parts that show all their words. */
  open: ReadonlySet<string>
}
const NO_CHOICES = { join: true, dayFirst: undefined, countsAll: undefined, joinedParts: new Set<string>(), cutAt: new Set<string>(), days: new Map(), added: new Map(), open: new Set<string>() }
export const NEW_DIARY: DiaryDraft = { text: '', step: 'paste', read: '', ...NO_CHOICES }

const partsWord = (n: number) => `${n} ${n === 1 ? 'part' : 'parts'}`
const pagesWord = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`
export const addedLine = (n: number) => `Added ${partsWord(n)} of your diary.`

const TOO_LONG = "That's too long to paste at once. Paste it in parts."
const TOO_MANY = `This splits into more than ${MAX_PARTS} parts. Paste it in smaller pieces.`
const NO_WORDS = 'There are no words in this text.'
const FILE_PROBLEM = {
  'not-text': "This file isn't plain text. Open it, copy the words and paste them here.",
  'too-long': TOO_LONG,
  unreadable: "This file can't be read. Open it, copy the words and paste them here.",
}
/** How long the choices rest before the pages are worked out: a long diary takes a moment. */
const REST_MS = 400
const NAME_CHARS = 80, WORDS_CHARS = 180, HINT_CHARS = 40

const shortDay = (iso: string) => `${+iso.slice(8)} ${MONTHS[+iso.slice(5, 7) - 1]}`
const nth = (n: number) => `${n}${n > 10 && n < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
const longDay = (iso: string) => `${nth(+iso.slice(8))} of ${FULL_MONTHS[+iso.slice(5, 7) - 1]}`

/** The start of a text on one line, cut between words where it can be. */
function start(text: string, max: number): string {
  // No more is looked at than may be shown.
  const line = text.slice(0, max * 2).replace(/\s+/g, ' ').trim()
  if (line.length <= max && text.length <= max * 2) return line
  const cut = line.slice(0, max), space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\ud800-\udbff]$/, '').trimEnd()}…`
}
const nameOf = (part: DiaryPart) => start(part.heading || part.text, NAME_CHARS)

const lineNo = (id: string) => Number(id.slice(1))
/** The part that holds each joined one: the last that starts before it. By the holder's id, the one joined last. */
function lastJoined(parts: DiaryPart[], joined: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>()
  for (const id of joined) {
    const holder = parts.filter((p) => lineNo(p.id) < lineNo(id)).at(-1)
    if (holder) out.set(holder.id, id)
  }
  return out
}

const without = <T,>(set: ReadonlySet<T>, x: T): Set<T> => { const s = new Set(set); s.delete(x); return s }
const withOne = <T,>(set: ReadonlySet<T>, x: T): Set<T> => new Set(set).add(x)

/** The answers in the book, in reading order. */
const answersOf = (book: Book) => book.pages.flatMap((p) => p.elements
  .flatMap((e) => (e.type === 'text' && e.role === 'prompt-answer' ? [{ id: e.id, block: e.block ?? e.id, y: e.box.y, page: p.id, day: p.day }] : []))
  .sort((a, b) => a.y - b.y))
const answerIds = (book: Book) => new Set(answersOf(book).map((a) => a.id))

/** The book with the parts in it, its pages that got words and the first of them. */
interface Worked { parts: IdPart[]; next: Book; pages: number; first: string | null; answers: ReadonlyMap<string, string[]> }
/** A part to be added, with its id in the diary. */
type IdPart = WritingPart & { id: string }
function workOut(book: Book, parts: IdPart[]): Worked {
  const next = parts.length ? addWriting(parts, writingMeasure(book))(book) : book
  const old = answerIds(book), fresh = answersOf(next).filter((a) => !old.has(a.id))
  // The parts of a day stand on its pages in their order, each a block, over as many pages as it takes.
  const answers = new Map<string, string[]>()
  for (const day of new Set(parts.map((p) => p.day))) {
    const blocks = new Map<string, string[]>()
    for (const a of fresh) if (a.day === day) blocks.set(a.block, [...(blocks.get(a.block) ?? []), a.id])
    const ids = [...blocks.values()], mine = parts.filter((p) => p.day === day)
    if (ids.length === mine.length) mine.forEach((p, i) => answers.set(p.id, ids[i]))
  }
  const got = [...new Set(fresh.map((a) => a.page))]
  return { parts, next, pages: got.length, first: got[0] ?? null, answers }
}

interface Row { part: DiaryPart; to: Goes | null; why: Why; /** The date that goes with the day before. */ date: string | null }

interface Props {
  book: Book
  items: MediaItem[]
  draft: RefObject<DiaryDraft>
  onClose(): void
  /** The book with the diary in it, the first page that got words, and how many parts were added. */
  onAdd(next: Book, first: string, parts: number): void
  returnFocusTo?: RefObject<HTMLElement | null>
}

export function PasteDiary({ book, items, draft: kept, onClose, onAdd, returnFocusTo }: Props) {
  const [draft, setDraft] = useState(kept.current)
  const update = useCallback((patch: (d: DiaryDraft) => Partial<DiaryDraft>) => {
    kept.current = { ...kept.current, ...patch(kept.current) }
    setDraft(kept.current)
  }, [kept])
  const covered = useKeyboardInset(), touch = useTouch()
  const title = useId(), msg = useId()
  const lang = langOf(book)
  const heading = useRef<HTMLHeadingElement>(null), area = useRef<HTMLTextAreaElement>(null), list = useRef<HTMLOListElement>(null)
  // `n` makes the same words said twice a new message.
  const [problem, setProblem] = useState<{ text: string; n: number } | null>(null)
  const complain = useCallback((text: string) => setProblem((was) => ({ text, n: (was?.n ?? 0) + 1 })), [])
  const [fileAdded, setFileAdded] = useState<string | null>(null)

  // The box is ready to be pasted into; by touch that would bring the keyboard up over the explanation.
  useEffect(() => { if (kept.current.step === 'paste' && !touch) area.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // What is typed stays in view in what the keyboard leaves of the window.
  useEffect(() => { if (covered && area.current && area.current === document.activeElement) area.current.scrollIntoView?.({ block: 'nearest' }) }, [covered])
  /** What gets the focus once the list has changed; the button that was pressed may be gone. */
  const focusNext = useRef<{ part: string; on: 'day' | 'join' | 'split' } | 'top' | null>(null)
  useLayoutEffect(() => {
    const to = focusNext.current
    if (!to) return
    focusNext.current = null
    const el = to === 'top' ? null : list.current?.querySelector<HTMLElement>(`[data-part="${to.part}"] [data-on="${to.on}"]`)
    ;(el ?? heading.current)?.focus()
  })

  // Worked out once: it reads every photo, and the book stays as it is while the window is open.
  const [trip] = useState(() => tripDays(book, items))
  const { step, read, join, dayFirst, countsAll, joinedParts, cutAt, days, added } = draft
  const here = useMemo(() => answerIds(book), [book])
  const split = useMemo(() => (step === 'check' ? splitDiary(read, trip, { join, dayFirst, joinedParts, cutAt }) : null), [step, read, trip, join, dayFirst, joinedParts, cutAt])
  const placed = useMemo(() => split && placeParts(book, split, trip, countsAll), [book, split, trip, countsAll])
  const rows = useMemo(() => (placed && split ? placed.places.map((p) => rowOf(p, split)) : []), [placed, split, days, added, here]) // eslint-disable-line react-hooks/exhaustive-deps
  function rowOf({ part, day, why }: Placed, from: Split): Row {
    const chosen = days.get(part.id)
    // Added with this window, it is in the book however its words were changed there since.
    if (why !== 'already' && added.get(part.id)?.some((id) => here.has(id))) { day = 'out'; why = 'already' }
    // A day chosen before the parts were added does not put them in the book again.
    const holds = chosen && (chosen.to === 'out' || trip.some((d) => d.day === chosen.to)) && !chosen.used?.some((id) => here.has(id))
    const to = holds ? chosen.to : day
    return { part, to, why: why === 'before' && to !== day ? null : why, date: why === 'before' ? partDate(part, from, trip) : null }
  }
  const undo = useMemo(() => lastJoined(split?.parts ?? [], joinedParts), [split, joinedParts])
  const waiting = rows.filter((r) => r.to === null)
  const wanted = useMemo(() => rows.flatMap(({ part, to }): IdPart[] => (typeof to === 'number' ? [{ id: part.id, day: to, line: faintLine(book, part, to, trip), text: part.text }] : [])), [rows, book, trip])

  // The pages are counted with the real fonts, once the choices have rested.
  const [fonts, setFonts] = useState(false)
  useEffect(() => {
    let here = true
    void loadWritingFonts(book).then(() => { if (here) setFonts(true) })
    return () => { here = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [worked, setWorked] = useState<Worked | null>(null)
  const [adding, setAdding] = useState(false) // pressed before the fonts had come
  const stale = worked?.parts !== wanted
  useEffect(() => {
    if (step !== 'check' || !fonts || !stale) return
    const timer = setTimeout(() => setWorked(workOut(book, wanted)), adding ? 0 : REST_MS)
    return () => clearTimeout(timer)
  }, [step, fonts, stale, wanted, book, adding])
  const tooFull = worked && !stale && worked.next.pages.length > LIMITS.pages
    ? `The book would get ${worked.next.pages.length.toLocaleString('en')} pages, and a saved book can have at most ${LIMITS.pages.toLocaleString('en')}. Leave some parts out.` : null

  function putIn(w: Worked) {
    setAdding(false)
    setWorked(w)
    if (w.next.pages.length > LIMITS.pages) { setNagged((n) => n + 1); return }
    if (!w.first) return
    update((d) => {
      const added = new Map(d.added), days = new Map(d.days)
      for (const [id, ids] of w.answers) {
        added.set(id, [...(added.get(id) ?? []), ...ids])
        const chosen = days.get(id)
        if (chosen) days.set(id, { ...chosen, used: ids })
      }
      return { added, days }
    })
    onAdd(w.next, w.first, w.parts.length)
  }
  /** How often Add was pressed while something was in its way: what that is, is then said aloud. */
  const [nagged, setNagged] = useState(0)
  function add(e: MouseEvent) {
    if (waiting.length) {
      setNagged((n) => n + 1)
      list.current?.querySelector<HTMLElement>(`[data-part="${waiting[0].part.id}"] [data-on="day"]`)?.focus()
      return
    }
    if (!fonts) { setAdding(true); return }
    guardPress(e)
    putIn(worked && !stale ? worked : workOut(book, wanted))
  }
  useEffect(() => { if (adding && worked && !stale) { if (waiting.length) setAdding(false); else putIn(worked) } }) // eslint-disable-line react-hooks/exhaustive-deps

  async function openFile(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget, file = input.files?.[0]
    if (!file) return
    setProblem(null); setFileAdded(null)
    const got = await readTextFile(file)
    input.value = '' // so that the same file can be chosen again
    if ('problem' in got) { complain(FILE_PROBLEM[got.problem]); return }
    if (!got.text.trim()) { complain('There are no words in this file.'); return }
    update((d) => ({ text: d.text.trim() ? `${d.text.trimEnd()}\n\n${got.text}` : got.text }))
    setFileAdded(`Added the words of ${file.name}.`)
  }

  const tooLong = draft.text.length > MAX_DIARY_CHARS
  function next(e: MouseEvent) {
    const stay = (why: string) => { complain(why); area.current?.focus() }
    if (tooLong) { stay(TOO_LONG); return }
    const { text } = kept.current, same = text === kept.current.read
    const d = same ? kept.current : { ...kept.current, ...NO_CHOICES }
    const first = splitDiary(text, trip, d)
    if (first.tooMany || !first.parts.length) { stay(first.tooMany ? TOO_MANY : NO_WORDS); return }
    // Add to the book comes where Next was: a double click must not press it.
    guardPress(e, { keyTwice: true })
    setProblem(null); setFileAdded(null)
    focusNext.current = 'top'
    update(() => ({ ...(same ? {} : NO_CHOICES), step: 'check', read: text }))
  }
  function back(e: MouseEvent) {
    guardPress(e, { keyTwice: true })
    setProblem(null); setNagged(0); setAdding(false)
    focusNext.current = 'top'
    update(() => ({ step: 'paste' }))
  }

  /** A choice that splits the text anew; one that makes too many parts is not taken. */
  const resplit = useCallback((patch: (d: DiaryDraft) => Partial<DiaryDraft>, focus?: typeof focusNext.current): void => {
    const d = { ...kept.current, ...patch(kept.current) }
    if (splitDiary(d.read, trip, d).tooMany) { complain(TOO_MANY); return }
    setProblem(null)
    if (focus) focusNext.current = focus
    update(() => d)
  }, [kept, trip, update, complain])
  const onDay = useCallback((id: string, to: Goes) => update((d) => ({ days: new Map(d.days).set(id, { to }) })), [update])
  const onOpen = useCallback((id: string) => update((d) => ({ open: d.open.has(id) ? without(d.open, id) : withOne(d.open, id) })), [update])
  const onCut = useCallback((id: string) => resplit((d) => (d.joinedParts.has(id) ? { joinedParts: without(d.joinedParts, id) } : { cutAt: withOne(d.cutAt, id) }), { part: id, on: 'day' }), [resplit])
  const onSplit = useCallback((id: string) => resplit((d) => ({ joinedParts: without(d.joinedParts, id) }), { part: id, on: 'join' }), [resplit])
  const onJoin = useCallback((id: string, above: string) => resplit(
    // A part started here by hand has no heading to give back.
    (d) => (d.cutAt.has(id) ? { cutAt: without(d.cutAt, id) } : { joinedParts: withOne(without(d.joinedParts, id), id) }),
    { part: above, on: kept.current.cutAt.has(id) ? 'day' : 'split' }), [resplit, kept])

  const missing = waiting.length ? `${partsWord(waiting.length)} still ${waiting.length === 1 ? 'needs' : 'need'} a day.` : null
  const was = book.pages.length, will = worked?.next.pages.length ?? was
  const plan = !worked ? 'Working out the pages…'
    : !worked.parts.length ? (missing ? null : 'Every part is left out, so there is nothing to add.')
    : `${partsWord(worked.parts.length)} on ${pagesWord(worked.pages)}. The book ${will === was ? 'stays at' : `grows from ${was} to`} ${pagesWord(will)}.`
  const trouble = tooLong ? { text: TOO_LONG, n: 0 } : problem
  const alert = trouble && <p key={`p${trouble.n}`} id={msg} role="alert" className="tb-paste__problem">{trouble.text}</p>

  return (
    <Modal labelledBy={title} className="tb-paste" backdropClassName="tb-paste-backdrop" backdropStyle={{ '--tb-covered': `${covered}px` } as CSSProperties} onClose={onClose} returnFocusTo={returnFocusTo}>
      <div className="tb-paste__body" data-step={step} data-covered={covered > 0 || undefined}>
        <h2 id={title} ref={heading} tabIndex={-1}>Paste in a diary</h2>
        {step === 'paste' ? (
          <>
            <p className="tb-hint">Paste what you wrote about the trip: notes, emails, a blog. It is split by its dates, and you see where each part goes before it is added.</p>
            <label className="tb-paste__box">
              <span>Your diary</span>
              <textarea ref={area} className="tb-input" lang={lang} value={draft.text} aria-invalid={trouble ? true : undefined} aria-describedby={trouble ? msg : undefined}
                onChange={(e) => { const text = e.target.value; setProblem(null); setFileAdded(null); update(() => ({ text })) }} />
            </label>
            <label className="tb-btn tb-btn--secondary tb-btn--sm tb-filebtn tb-paste__file">
              <FileText aria-hidden="true" className="tb-icon" />
              Open a text file…
              <input type="file" accept=".txt,.md,.markdown,.text,text/plain,text/markdown" onChange={openFile} className="tb-filebtn__input" />
            </label>
          </>
        ) : (
          <>
            <p className="tb-hint">This is how it was split. Check where each part goes.</p>
            {split?.order && (
              <Ask words={`Is ${split.order.example} the ${longDay(split.order.dayFirst)} or the ${longDay(split.order.monthFirst)}?`}
                yes={longDay(split.order.dayFirst)} no={longDay(split.order.monthFirst)} value={dayFirst} onChange={(on) => resplit(() => ({ dayFirst: on }))} />
            )}
            {placed?.askCount && (
              <Ask words={`Your diary counts days. Is its Day ${placed.askCount.dayN} the ${shortDay(placed.askCount.everyDay)} (counting every day) or ${shortDay(placed.askCount.book)} (the book's Day ${placed.askCount.dayN})?`}
                yes={`${shortDay(placed.askCount.everyDay)}, counting every day`} no={`${shortDay(placed.askCount.book)}, the book's Day ${placed.askCount.dayN}`}
                value={countsAll} onChange={(on) => update(() => ({ countsAll: on }))} />
            )}
            {split?.joined && (
              <label className="tb-paste__tick"><input type="checkbox" checked={join} onChange={(e) => { const on = e.target.checked; resplit(() => ({ join: on })) }} />Join lines that were cut short</label>
            )}
            <ol ref={list} className="tb-paste__parts">
              {rows.map((r, i) => (
                <PartCard key={r.part.id} part={r.part} to={r.to} why={r.why} date={r.date} trip={trip} lang={lang} open={draft.open.has(r.part.id)} nagged={nagged > 0 && r.to === null}
                  above={i ? rows[i - 1].part.id : null} joined={undo.get(r.part.id) ?? null} onDay={onDay} onOpen={onOpen} onCut={onCut} onSplit={onSplit} onJoin={onJoin} />
              ))}
            </ol>
          </>
        )}
      </div>
      <div className="tb-paste__foot">
        <div className="tb-paste__say">
          {alert}
          <div role="status" aria-atomic="false">
            {step === 'paste' ? fileAdded && <p>{fileAdded}</p> : (
              <>
                {!tooFull && plan && <p data-stale={worked && stale ? true : undefined}>{plan}</p>}
                {!nagged && (tooFull ?? missing) && <p className={tooFull ? 'tb-paste__problem' : undefined}>{tooFull ?? missing}</p>}
              </>
            )}
          </div>
          {step === 'check' && nagged > 0 && (tooFull ?? missing) && <p key={`n${nagged}`} role="alert" className="tb-paste__problem">{tooFull ?? missing}</p>}
        </div>
        <div className="tb-paste__acts">
          {step === 'check' && <Button onClick={back}>Back</Button>}
          <Button onClick={onClose}>Cancel</Button>
          {step === 'paste' ? <Button variant="primary" disabled={!draft.text.trim()} onClick={next}>Next</Button>
            : <Button variant="primary" disabled={!waiting.length && !wanted.length} aria-busy={adding || undefined} onClick={add}>Add to the book</Button>}
        </div>
      </div>
    </Modal>
  )
}

/** One question about the whole diary, with two answers. */
function Ask({ words, yes, no, value, onChange }: { words: string; yes: string; no: string; value: boolean | undefined; onChange(on: boolean): void }) {
  const id = useId()
  return (
    <div role="radiogroup" aria-labelledby={id} className="tb-paste__ask">
      <p id={id}>{words}</p>
      {[true, false].map((on) => (
        <label key={String(on)}><input type="radio" name={id} checked={value === on} onChange={() => onChange(on)} />{on ? yes : no}</label>
      ))}
    </div>
  )
}

interface PartProps {
  part: DiaryPart
  to: Goes | null
  why: Why
  date: string | null
  trip: ReturnType<typeof tripDays>
  lang: LangId
  open: boolean
  /** Add was pressed while this one waits. */
  nagged: boolean
  /** The id of the part above; null for the first. */
  above: string | null
  /** The part last joined to this one. */
  joined: string | null
  onDay(id: string, to: Goes): void
  onOpen(id: string): void
  onCut(id: string): void
  onSplit(id: string): void
  onJoin(id: string, above: string): void
}

/** One part: drawn again only when something about it changes, as there may be hundreds. */
const PartCard = memo(function PartCard({ part, to, why, date, trip, lang, open, nagged, above, joined, onDay, onOpen, onCut, onSplit, onJoin }: PartProps) {
  const notes = useId()
  const own = useMemo(() => paragraphsOf(part), [part])
  const said = [
    why === 'before' && date && `${shortDay(date)} is not in the book, so it goes with the day before.`,
    why === 'already' && 'Already in the book.',
    why === 'outside' && 'This date is not in the trip.',
    part.hint && `There may be another date in here: '${start(part.hint, HINT_CHARS)}'`,
  ].filter(Boolean)
  return (
    <li>
      <div role="group" aria-label={nameOf(part)} data-part={part.id} data-out={to === 'out' || undefined} className="tb-paste__part">
        {part.heading && <h3 lang={lang}>{start(part.heading, NAME_CHARS)}</h3>}
        <div lang={lang} className="tb-paste__words">
          {!open ? <p>{start(part.text, WORDS_CHARS)}</p> : own.map((p, i) => (
            <div key={p.id}>
              {i > 0 && <button type="button" lang="en" className="tb-paste__cut" aria-label={`Start a new part here: ${start(p.text, HINT_CHARS)}`} onClick={() => onCut(p.id)}><span>Start a new part here</span></button>}
              <p>{p.text}</p>
            </div>
          ))}
        </div>
        {said.length > 0 && <div id={notes} className="tb-paste__notes">{said.map((s, i) => <p key={i}>{s}</p>)}</div>}
        <label className="tb-paste__goes">
          <span>Goes to</span>
          <select className="tb-select" data-on="day" value={to ?? ''} aria-invalid={nagged || undefined} aria-describedby={said.length ? notes : undefined}
            onChange={(e) => onDay(part.id, e.target.value === 'out' ? 'out' : Number(e.target.value))}>
            {to === null && <option value="" disabled>Choose a day…</option>}
            {trip.map((d) => <option key={d.day} value={d.day}>{d.label}</option>)}
            <option value="out">Leave out</option>
          </select>
        </label>
        <div className="tb-paste__more">
          {(own.length > 1 || part.text.length > WORDS_CHARS) && <Button size="sm" variant="ghost" onClick={() => onOpen(part.id)}>{open ? 'Show less' : 'Show all the words'}</Button>}
          {above && <Button size="sm" variant="ghost" data-on="join" onClick={() => onJoin(part.id, above)}>Join to the part above</Button>}
          {joined && <Button size="sm" variant="ghost" data-on="split" onClick={() => onSplit(joined)}>Split again</Button>}
        </div>
      </div>
    </li>
  )
})
