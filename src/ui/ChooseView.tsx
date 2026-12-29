// Going through the photos one by one, over the whole screen: a large photo to keep or skip, alike ones together, the
// poor ones last, until as many are kept as were wanted. Where one is comes from the book alone (see core/choose): the
// next is the first photo not decided yet, so it can be left at any moment. What is only of this visit is kept here:
// the steps that can be taken back, and the skipped ones looked at again.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { BookOpen, Check, CircleCheck, Maximize2, Minus, Pencil, Plus, Undo2, X } from 'lucide-react'
import { alikeGroups, bestOf, clampGoal, decidePhotos, howItStands, leaveOut, passGoal, setGoal, stepsToGo, type ChoiceStep } from '../core/choose'
import { shortDate } from '../core/dates'
import type { MediaItem, groupByDay } from '../core/media'
import { MAX_GOAL, MIN_GOAL, type Book } from '../core/model'
import type { Op } from '../core/ops'
import type { Features } from '../core/score'
import { personOf } from '../core/whose'
import { EDGE, TAP_SLOP, swipeOf } from './Editor/gestures'
import { isTyping } from './keys'
import { Button, IconButton, Modal, ProgressBar } from './kit'
import { DATE_WORDS } from './PhotoDates'
import { sharpEdge, usePictures, type Picture } from './pictures'
import { guardPress } from './pressGuard'
import { isFinger, mainlyTouch, useTouch } from './touch'
import { useBook } from './useBook'

/**
 * A photo counts as seen this long (ms) after it was drawn, and a button as meant this long after others stood in its
 * place: the second press of a quick double one comes sooner.
 */
export const SEEN_MS = 300
const LONG_PRESS_MS = 500
/** How many steps after this one have their pictures made ready. */
const AHEAD = 2
const GAP = 8

type Days = ReturnType<typeof groupByDay>
/** The skipped ones being looked at again, and which is next. */
interface Again { steps: ChoiceStep[]; at: number }
/** What can be taken back: the step it was (none for what is no step), what was chosen, and, of a skipped one looked at again, the place among them. */
interface Done { step: ChoiceStep | null; chosen: string[]; changed: boolean; again: Again | null }

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const dayName = (date: string) => shortDate(date).replace(/ \d{4}$/, '')
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
function aDay(goal: number, days: number): string {
  const n = goal / Math.max(1, days)
  return n >= 0.75 ? `about ${Math.round(n)} a day` : 'less than one a day'
}
/** 'day 4', 'days 6 to 9', 'days 2 and 5', 'days 2, 5 and 7', or how many when they are many. */
function daysText(days: number[]): string {
  if (days.length === 1) return `day ${days[0]}`
  if (days.length > 2 && days.at(-1)! - days[0] === days.length - 1) return `days ${days[0]} to ${days.at(-1)}`
  return days.length > 4 ? `${days.length} of the days` : `days ${days.slice(0, -1).join(', ')} and ${days.at(-1)}`
}

export interface ChooseViewProps {
  /** The trip's photos by day, as the book has them now. */
  days: Days
  features: Map<string, Features>
  hasPages: boolean
  /** See PickScreen. */
  noteOld?(b: Book, origin?: number): Book
  onBuild(): void
  onClose(): void
  /** To the photos without a date, on the Pick screen. */
  onDates(): void
  returnFocusTo: RefObject<HTMLElement | null>
}

export function ChooseView({ days, features, hasPages, noteOld = (b) => b, onBuild, onClose, onDates, returnFocusTo }: ChooseViewProps) {
  const { book, apply, applyThroughout, undo, undoable } = useBook()
  const touch = useTouch()
  const items = useMemo(() => new Map(days.flatMap((d) => d.items.map((i) => [i.id, i] as const))), [days])
  const groups = useMemo(() => alikeGroups(days, features, book.cameraOffsetsMin), [days, features, book.cameraOffsetsMin])
  const toGo = useMemo(() => stepsToGo(groups, book), [groups, book.photos, book.picks]) // eslint-disable-line react-hooks/exhaustive-deps
  const stands = useMemo(() => howItStands(days, book), [days, book.photos, book.picks]) // eslint-disable-line react-hooks/exhaustive-deps
  const goal = book.choosing?.goal

  const whose = (id: string) => personOf(items.get(id)?.relPath ?? id, book.folders)?.name

  const [goalOpen, setGoalOpen] = useState(false)
  const [poorOpen, setPoorOpen] = useState(false)
  const [again, setAgain] = useState<Again | null>(null)
  /** A step just taken back, to be decided anew before anything else. */
  const [back, setBack] = useState<{ step: ChoiceStep; chosen: string[] } | null>(null)
  const [done, setDone] = useState<Done[]>([])
  const visit = useRef({}).current
  // Of a very long visit the history may have made its first steps one, or one with what was there before.
  const canBack = !!done.length && (!done.at(-1)!.changed || undoable(visit) > 0)
  /** Counts the steps shown, so that the same photos shown again are seen anew. */
  const [turn, setTurn] = useState(0)
  const [marked, setMarked] = useState<{ turn: number; ids: string[] } | null>(null)
  const [large, setLarge] = useState<string | null>(null)

  const repeat = again?.steps[again.at] ?? null
  const step = back?.step ?? repeat ?? toGo.days[0] ?? toGo.poor[0] ?? null
  const reached = goal !== undefined && stands.kept >= goal && book.choosing?.passed !== goal
  const view = goal === undefined || goalOpen ? 'goal'
    : back ? 'step'
    : reached ? 'end'
    : repeat || toGo.days.length ? 'step'
    : toGo.poor.length ? (poorOpen ? 'step' : 'poor')
    : 'end'
  const alike = !!step && step.ids.length > 1
  const chosen = !step ? [] : marked?.turn === turn ? marked.ids : back?.chosen ?? (repeat ? [] : alike ? bestOf(step.ids, features, book) : [])

  // The pictures of this step and the next ones, the sharp ones only of single photos and of the one shown large.
  const [stage, setStage] = useState({ w: 360, h: 480 })
  const upcoming = useMemo(() => {
    const rest = [...(again?.steps.slice(again.at) ?? []), ...toGo.days, ...toGo.poor].filter((s) => s.key !== step?.key)
    return [...(step ? [step] : []), ...rest.slice(0, AHEAD)]
  }, [step, again, toGo])
  const sharp = large ? [large] : upcoming.filter((s) => s.ids.length === 1).map((s) => s.ids[0])
  const picture = usePictures(upcoming.flatMap((s) => s.ids), sharp, sharpEdge(stage.w, stage.h, window.devicePixelRatio || 1))

  // Which photos of this turn have been drawn, and when the last one was.
  const seen = useRef({ turn: -1, ids: new Set<string>(), at: 0 })
  const drawn = useCallback((id: string) => {
    if (seen.current.turn !== turn) seen.current = { turn, ids: new Set(), at: 0 }
    if (seen.current.ids.has(id)) return
    seen.current.ids.add(id)
    seen.current.at = performance.now()
  }, [turn])
  // When the buttons last became others: on closing the large view "Skip all" comes where "Back to all" was.
  const swapped = useRef(0)
  useLayoutEffect(() => { swapped.current = performance.now() }, [view, turn, large])
  const isMeant = () => performance.now() - swapped.current >= SEEN_MS
  const meant = (act: (e: MouseEvent) => void) => (e: MouseEvent) => { if (isMeant()) act(e) }
  const wasSeen = () => view === 'step' && !large && !!step && isMeant() && seen.current.turn === turn && step.ids.every((id) => seen.current.ids.has(id)) && performance.now() - seen.current.at >= SEEN_MS

  /** What was just done, said with the next step. */
  const did = useRef('')
  const next = () => { setTurn((t) => t + 1); setLarge(null) }
  function record(op: Op, entry: Omit<Done, 'changed'>) {
    const changed = op(book) !== book
    if (changed) apply((b) => op(noteOld(b)), { choice: true, visit })
    setDone((d) => [...d, { ...entry, changed }])
  }
  function decide(keep: readonly string[]) {
    if (!step || !wasSeen()) return
    const isRepeat = repeat?.key === step.key
    record(decidePhotos(new Map(step.ids.map((id) => [id, keep.includes(id)]))), { step, chosen: [...keep], again: isRepeat ? again : null })
    did.current = !alike ? (keep.length ? 'Kept.' : 'Skipped.') : keep.length ? `${keep.length} kept, ${step.ids.length - keep.length} skipped.` : 'All skipped.'
    setBack(null)
    if (isRepeat) setAgain({ ...again!, at: again!.at + 1 })
    next()
  }
  const keepThese = () => { if (!alike) decide(step?.ids ?? []); else if (chosen.length) decide(chosen) }
  function takeBack() {
    const last = done.at(-1)
    if (!last || !canBack) return
    if (last.changed) undo()
    setDone(done.slice(0, -1))
    if (last.again) setAgain(last.again)
    setBack(last.step && { step: last.step, chosen: last.chosen })
    did.current = 'Taken back.'
    next()
  }
  /** When a press of "Undo last" last took a step back: the second of a double one takes no other. A key counts each time. */
  const undoneAt = useRef(-Infinity)
  function pressUndo(e: MouseEvent) {
    // By when it was pressed, not when it is heard: drawing the step before may come between.
    // It has put the focus back on the button, where Enter would take back another.
    if (e.detail && e.timeStamp - undoneAt.current < SEEN_MS) { focusOn(main.current ?? title.current); return }
    if (e.detail && canBack) undoneAt.current = e.timeStamp
    takeBack()
  }
  function mark(id: string) {
    if (!step?.ids.includes(id)) return
    const on = !chosen.includes(id)
    setMarked({ turn, ids: step.ids.filter((x) => (x === id ? on : chosen.includes(x))) })
  }
  function leavePoorOut() {
    record(decidePhotos(new Map(toGo.poor.flatMap((s) => s.ids.map((id) => [id, false] as const)))), { step: null, chosen: [], again: null })
    did.current = 'Left out.'
    next()
  }
  function leaveOthersOut() {
    record(leaveOut(stands.others.app), { step: null, chosen: [], again: null })
    did.current = `${count(stands.others.app.length, 'photo')} left out of the book.`
    next()
  }
  function lookAgain() {
    const { days: d, poor } = stepsToGo(groups, book, 'skipped')
    setAgain({ steps: [...d, ...poor], at: 0 })
    did.current = ''
    next()
  }

  const changeGoal = () => { did.current = ''; setGoalOpen(true) }

  /** The focus was moved with Tab, so Enter is for the button it is on. A click leaves the focus on a button too. */
  const tabbed = useRef(false)
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {})
  useLayoutEffect(() => {
    onKey.current = (e) => {
      if (e.key === 'Tab') { tabbed.current = true; return }
      if (e.defaultPrevented || e.isComposing || isTyping(e.target)) return
      const on = e.target instanceof Element ? e.target.closest('button') : null
      if (view === 'goal') return
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'z') { e.preventDefault(); if (!e.repeat) takeBack(); return }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      // A key held down decides one photo, on a button too.
      if (e.repeat) { if (k === 'Enter' || k === 'Backspace') e.preventDefault(); return }
      if (k === 'Backspace') { e.preventDefault(); takeBack(); return }
      if (view !== 'step' || large) return
      if (k === 'ArrowRight' || k === 'k') { e.preventDefault(); keepThese() }
      else if (k === 'ArrowLeft' || k === 's') { e.preventDefault(); decide([]) }
      else if (alike && /^[1-9]$/.test(k)) { const id = step!.ids[Number(k) - 1]; if (id) { mark(id); focusOn(main.current) } }
      else if (alike && k === 'Enter' && !(on && tabbed.current)) { e.preventDefault(); keepThese() }
    }
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey.current(e)
    const pressed = () => { tabbed.current = false }
    window.addEventListener('keydown', listen)
    window.addEventListener('pointerdown', pressed, true)
    return () => { window.removeEventListener('keydown', listen); window.removeEventListener('pointerdown', pressed, true) }
  }, [])

  // For a screen reader: what was done, how far one is, what is shown now.
  const what = (() => {
    if (view !== 'step' || !step) return ''
    const when = step.date === 'undated' ? 'no date' : `day ${step.day}, ${dayName(step.date)}`
    if (alike) return `${step.ids.length} alike photos, ${when}.`
    const name = whose(step.ids[0])
    const from = items.get(step.ids[0])?.dated?.from
    return `Photo ${baseName(step.ids[0])}, ${when}.${name ? ` From ${name}.` : ''}${isSuggested(step.ids[0]) ? ' Suggested.' : ''}${from ? ` ${DATE_WORDS[from]}.` : ''}`
  })()
  const far = stands.kept > goal! ? `${stands.kept} kept, you wanted ${goal}` : `${stands.kept} of ${goal} kept`

  // A button that was pressed may be gone with its screen, or the focus be on "Undo last" or "Skip all", which Enter would
  // press: on to the next screen's name or field, or, among the photos, to Keep. This comes before the new step is said
  // (below), as a screen reader drops what it is saying when the focus moves.
  const title = useRef<HTMLHeadingElement>(null), main = useRef<HTMLButtonElement>(null), field = useRef<HTMLInputElement>(null)
  const focusOn = (el: HTMLElement | null) => { tabbed.current = false; el?.focus({ preventScroll: true }) }
  const was = useRef<{ view: string; large: string | null } | null>(null)
  useEffect(() => {
    const at = document.activeElement, before = was.current
    was.current = { view, large }
    const move = !at?.closest('.tb-choose') || before?.view !== view || !!at.closest('.tb-choose__undo')
    if (view === 'goal') {
      // At first a finger is spared the keyboard, which would cover half of what is asked.
      if (!move) return
      if (goal === undefined && (touch || mainlyTouch())) focusOn(title.current)
      else { focusOn(field.current); field.current?.select() }
    } else if (view === 'step' && !large) {
      if (move || alike || before?.large) focusOn(main.current)
    } else if (move) focusOn(title.current)
  }, [view, turn, large]) // eslint-disable-line react-hooks/exhaustive-deps

  const [said, setSaid] = useState('')
  useEffect(() => {
    if (view !== 'goal') setSaid([did.current, `${far}, ${stands.left} left.`, what].filter(Boolean).join(' '))
  }, [turn, view]) // eslint-disable-line react-hooks/exhaustive-deps

  function isSuggested(id: string): boolean {
    const p = book.photos.find((x) => x.id === id)
    return !!p && !p.decided && !p.setDay && book.picks.includes(id)
  }

  /** The rest of the press that closes it is not for what was behind it, nor for the button there that gets the focus. */
  const leave = (e: MouseEvent, then?: () => void) => { guardPress(e, { keyTwice: true }); onClose(); then?.() }
  const escape = () => { if (large) setLarge(null); else if (goalOpen) setGoalOpen(false); else onClose() }
  const heading = view === 'goal' ? 'How many photos do you want?'
    : view === 'poor' ? 'The last ones'
    : view === 'end' ? (reached ? `You have your ${goal} photos` : 'You have gone through all your photos')
    : step!.date === 'undated' ? 'No date' : `Day ${step!.day} · ${dayName(step!.date)}`
  /** Skipped ones left to look at again: the goal may be reached among them. */
  const more = !!again && again.at < again.steps.length
  const guessed = alike ? step.ids.map((id) => items.get(id)?.dated?.from).find((f) => f === 'name' || f === 'google') : undefined
  const dayKept = step ? stands.keptOn.get(step.date) ?? 0 : 0
  const undoButton = <Button size="sm" variant="ghost" icon={<Undo2 />} className="tb-choose__undo" aria-disabled={!canBack} onClick={pressUndo}>Undo last</Button>

  return (
    <Modal labelledBy="tb-choose-title" className="tb-choose" backdropClassName="tb-choose-backdrop" data-testid="choose" onClose={escape} returnFocusTo={returnFocusTo}>
      <div className="tb-choose__in" data-view={view}>
        <header className="tb-choose__head">
          <IconButton label="Close. It carries on where you left off" icon={<X />} onClick={(e) => leave(e)} />
          {view === 'step' ? <h2 id="tb-choose-title" ref={title} tabIndex={-1} className="tb-choose__title">{heading}</h2> : <span />}
          {view === 'goal' ? <span /> : undoButton}
        </header>

        {view === 'goal' && (
          <GoalForm title={title} field={field} first={goal === undefined} start={goal ?? clampGoal(book.picks.filter((id) => items.has(id)).length)} days={stands.days} decided={stands.kept + stands.skipped}
            onSet={(n) => { if (!isMeant()) return; applyThroughout((b, origin) => setGoal(n)(noteOld(b, origin))); setGoalOpen(false) }} onCancel={goalOpen ? meant(() => setGoalOpen(false)) : undefined} />
        )}

        {view === 'step' && step && (
          <>
            <div className="tb-choose__far">
              <div className="tb-choose__counts">
                <button type="button" className="tb-choose__goal" title="Change how many you want" onClick={changeGoal}
                  aria-label={`${far}. Change how many you want`}>{far} <Pencil className="tb-icon" aria-hidden="true" /></button>
                <span data-testid="choose-left">{stands.left} left</span>
              </div>
              <ProgressBar size="sm" value={(100 * stands.kept) / goal!} label="Photos kept" valueText={far} />
              {step.date !== 'undated' && <p className="tb-hint tb-choose__pace">Day {step.day}: {dayKept} kept, {aDay(goal!, stands.days).replace(' a day', '')} fits your goal</p>}
            </div>
            {alike && !large && <p className="tb-choose__ask">These {step.ids.length} look alike. Keep the best?{guessed && <span className="tb-hint tb-choose__guess">{DATE_WORDS[guessed]}</span>}</p>}
            <Stage key={large ? `large ${large}` : turn} onSize={setStage} swipe={!alike} onSwipe={(keep) => (keep ? keepThese() : decide([]))}>
              {(size) => (large ? <Shot id={large} picture={picture(large)} box={size} label={baseName(large)} />
                : !alike ? (
                  <Shot id={step.ids[0]} picture={picture(step.ids[0])} box={size} onDrawn={drawn} label={`Photo ${baseName(step.ids[0])}`}>
                    {isSuggested(step.ids[0]) && <span className="tb-choose__tag">Suggested</span>}
                    <DateTag item={items.get(step.ids[0])} />
                    <WhoTag name={whose(step.ids[0])} />
                  </Shot>
                ) : <Alike ids={step.ids} chosen={chosen} size={size} picture={picture} onDrawn={drawn} onMark={(id) => { if (isMeant()) mark(id) }} onLarge={(id) => { if (isMeant()) setLarge(id) }} numbers={!touch} whose={whose} />)}
            </Stage>
            <div className="tb-choose__foot">
              {large ? (
                <div className="tb-choose__buttons">
                  <Button size="lg" onClick={meant(() => setLarge(null))}>Back to all {step.ids.length}</Button>
                  <Button size="lg" aria-pressed={chosen.includes(large)} icon={chosen.includes(large) ? <Check /> : undefined} onClick={meant(() => mark(large))}>{chosen.includes(large) ? 'Chosen' : 'Choose this one'}</Button>
                </div>
              ) : (
                <div className="tb-choose__buttons">
                  <Button key="skip" size="lg" onClick={() => decide([])}>{alike ? 'Skip all' : 'Skip'}</Button>
                  <Button key="keep" ref={main} size="lg" variant="primary" aria-disabled={alike && !chosen.length} onClick={keepThese}>{!alike ? 'Keep' : `Keep ${chosen.length || 'none'}`}</Button>
                </div>
              )}
              {!large && <p className="tb-hint tb-choose__how">{alike ? (touch ? 'Tap those to keep. Hold one to see it large' : 'Or press 1 to 9 to choose, Enter to go on') : touch ? 'Or swipe: left to skip, right to keep' : 'Or press ← to skip, → to keep'}</p>}
            </div>
          </>
        )}

        {view === 'poor' && (
          <div className="tb-choose__panel">
            <h2 id="tb-choose-title" ref={title} tabIndex={-1}>{heading}</h2>
            <p>{count(stands.left, 'dark, small or screenshot photo')}. Look at {stands.left === 1 ? 'it' : 'them'}?</p>
            <div className="tb-choose__stack">
              <Button size="lg" variant="primary" onClick={meant(leavePoorOut)}>Leave {stands.left === 1 ? 'it' : 'them'} out</Button>
              <Button size="lg" onClick={meant(() => { did.current = ''; setPoorOpen(true); next() })}>Look at {stands.left === 1 ? 'it' : 'them'}</Button>
              <Button size="lg" variant="ghost" onClick={meant(changeGoal)}>Change the number</Button>
            </div>
          </div>
        )}

        {view === 'end' && (
          <div className="tb-choose__panel">
            <div className="tb-choose__words">
              <CircleCheck className="tb-choose__done" aria-hidden="true" />
              <h2 id="tb-choose-title" ref={title} tabIndex={-1}>{heading}</h2>
              {stands.kept < goal! ? <p>You kept {stands.kept} of the {goal} you wanted.</p> : (stands.kept > goal! || !reached) && <p>You kept {stands.kept}, and wanted {goal}.</p>}
              {stands.others.app.length > 0 && (
                <p>
                  The book also has the app&apos;s {count(stands.others.app.length, 'pick')} from {daysText(stands.others.days)}.{' '}
                  <Button size="sm" onClick={meant(leaveOthersOut)}>Leave {stands.others.app.length === 1 ? 'that' : 'those'} out</Button>
                </p>
              )}
              {stands.others.byHand > 0 && <p>It also has {count(stands.others.byHand, 'photo')} you put on a day yourself and have not gone through.</p>}
              {stands.undated > 0 && (
                <p>
                  {count(stands.undated, 'photo')} {stands.undated === 1 ? 'has' : 'have'} no date, so {stands.undated === 1 ? 'it is' : 'they are'} not in the book.{' '}
                  <Button size="sm" onClick={meant((e) => leave(e, onDates))}>Put {stands.undated === 1 ? 'it' : 'them'} on a day</Button>
                </p>
              )}
            </div>
            <div className="tb-choose__stack">
              <Button size="lg" variant="primary" icon={<BookOpen />} disabled={!book.picks.some((id) => items.has(id))} onClick={meant((e) => leave(e, onBuild))}>{hasPages ? 'Rebuild layout' : 'Build book'}</Button>
              {(stands.left > 0 || more) && <Button size="lg" onClick={meant(() => { did.current = ''; applyThroughout(passGoal); next() })}>Keep going</Button>}
              {stands.left === 0 && !more && stands.skipped > 0 && <Button size="lg" onClick={meant(() => { if (reached) applyThroughout(passGoal); lookAgain() })}>Look again at the ones you skipped</Button>}
              <div className="tb-choose__pair">
                <Button size="lg" onClick={meant((e) => leave(e))}>Look at my {stands.kept}</Button>
                <Button size="lg" onClick={meant(changeGoal)}>Change the number</Button>
              </div>
              {stands.left > 0 && <p className="tb-hint">Stop any time. It carries on where you left off.</p>}
            </div>
          </div>
        )}
        <span role="status" className="tb-sr-only">{said}</span>
      </div>
    </Modal>
  )
}

/** How many photos are wanted: asked at first, and changed later. */
function GoalForm({ title, field, first, start, days, decided, onSet, onCancel }: {
  title: RefObject<HTMLHeadingElement | null>; field: RefObject<HTMLInputElement | null>; first: boolean; start: number; days: number; decided: number; onSet(n: number): void; onCancel?(e: MouseEvent): void
}) {
  const [text, setText] = useState(String(start))
  const n = /^\s*\d+\s*$/.test(text) ? Number(text) : NaN
  const ok = n >= MIN_GOAL && n <= MAX_GOAL
  const by = (d: number) => setText(String(clampGoal((Number.isNaN(n) ? start : n) + d)))
  return (
    <form className="tb-choose__panel" onSubmit={(e) => { e.preventDefault(); if (ok) onSet(n) }}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault() /* still held from the button that asked */ }}>
      <h2 id="tb-choose-title" ref={title} tabIndex={-1}>How many photos do you want?</h2>
      <div className="tb-choose__number">
        <IconButton label="Fewer" variant="secondary" icon={<Minus />} onClick={() => by(-5)} />
        <input ref={field} type="number" inputMode="numeric" className="tb-input" min={MIN_GOAL} max={MAX_GOAL} value={text} aria-labelledby="tb-choose-title" aria-describedby="tb-choose-goal" aria-invalid={!ok} onChange={(e) => setText(e.target.value)} />
        <IconButton label="More" variant="secondary" icon={<Plus />} onClick={() => by(5)} />
      </div>
      {ok ? <p id="tb-choose-goal">That is {aDay(n, days)}.</p> : <p id="tb-choose-goal" role="alert" className="tb-pick__error">Choose a number from {MIN_GOAL} to {MAX_GOAL}.</p>}
      {first && (
        <p className="tb-hint">
          {decided > 0 ? `You have decided on ${count(decided, 'photo')} already, and go on from there.` : 'You see your photos one by one, and keep or skip each. Those you don\'t get to stay as the app picked them.'} You can change the number at any time.
        </p>
      )}
      <div className="tb-choose__stack">
        <Button size="lg" variant="primary" type="submit">{first ? 'Start' : 'Use this number'}</Button>
        {onCancel && <Button size="lg" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  )
}

function DateTag({ item }: { item?: MediaItem }) {
  return item?.dated ? <span className="tb-choose__tag tb-choose__tag--date">{DATE_WORDS[item.dated.from]}</span> : null
}

/** Whose photo it is, where the book has a name for that. */
function WhoTag({ name }: { name?: string }) {
  return name ? <span className="tb-choose__tag tb-choose__tag--who">{name}</span> : null
}

interface Size { w: number; h: number }

/** The browser's own zoom, by two fingers. */
const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01

/**
 * The room for the photos, and the finger that moves a single one to a side. A drag from the edge of the screen is the
 * browser's, and so is every one while the page is zoomed in: it looks around the photo.
 */
function Stage({ swipe, onSwipe, onSize, children }: { swipe: boolean; onSwipe(keep: boolean): void; onSize(s: Size): void; children(size: Size): ReactNode }) {
  const el = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const node = el.current!
    const measure = () => {
      const s = { w: node.clientWidth || 360, h: node.clientHeight || 480 }
      setSize((was) => (was.w === s.w && was.h === s.h ? was : s))
      onSize(s)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(node)
    // Else a browser may take a quick drag for a fling, and swallow the tap after it.
    const ours = (e: TouchEvent) => { if (swipe && e.cancelable && e.touches.length === 1 && !isZoomed()) e.preventDefault() }
    node.addEventListener('touchmove', ours, { passive: false })
    return () => { ro.disconnect(); node.removeEventListener('touchmove', ours) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const from = useRef<{ id: number; x: number; y: number; t: number; along: boolean } | null>(null)
  const [dx, setDx] = useState(0)
  // How a finger may move the page is settled before it comes down, so the zoom is followed.
  const [zoomed, setZoomed] = useState(isZoomed)
  useEffect(() => {
    const v = window.visualViewport, look = () => setZoomed(isZoomed())
    look()
    v?.addEventListener('resize', look)
    // Two fingers zoom, wherever the second comes down; the one that stays longer begins nothing.
    const second = (e: globalThis.PointerEvent) => { if (isFinger(e) && !e.isPrimary) drop() }
    window.addEventListener('pointerdown', second, true)
    return () => { v?.removeEventListener('resize', look); window.removeEventListener('pointerdown', second, true) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const drop = () => { from.current = null; setDx(0) }
  const down = (e: PointerEvent) => {
    if (!swipe || !isFinger(e) || !e.isPrimary) return
    if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return
    from.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, along: false }
  }
  const move = (e: PointerEvent) => {
    const f = from.current
    if (!f || e.pointerId !== f.id) return
    if (isZoomed()) { drop(); return }
    const x = e.clientX - f.x, y = e.clientY - f.y
    if (!f.along) {
      if (Math.hypot(x, y) < TAP_SLOP) return
      if (Math.abs(x) <= Math.abs(y)) { drop(); return }
      f.along = true
      try { el.current?.setPointerCapture?.(e.pointerId) } catch { /* it was lifted already */ }
    }
    setDx(x)
  }
  const up = (e: PointerEvent) => {
    const f = from.current
    if (!f || e.pointerId !== f.id) return
    drop()
    const dir = f.along ? swipeOf(e.clientX - f.x, e.clientY - f.y, e.timeStamp - f.t) : null
    if (dir) onSwipe(dir === -1)
  }
  const way = Math.abs(dx) >= 30 ? (dx > 0 ? 'keep' : 'skip') : undefined
  return (
    <div ref={el} className="tb-choose__stage" data-swipe={(swipe && !zoomed) || undefined} data-way={way} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={drop}>
      <div className="tb-choose__sheet" style={dx && !calm() ? { transform: `translateX(${dx}px) rotate(${dx / 40}deg)`, transition: 'none' } : undefined}>{size.w > 0 && children(size)}</div>
      {way && <span className="tb-choose__way" aria-hidden="true">{way === 'keep' ? 'Keep' : 'Skip'}</span>}
    </div>
  )
}

/** The size of a picture of this shape in a box, whole. */
const fitIn = (ratio: number, box: Size) => { const w = Math.min(box.w, box.h * ratio); return { width: Math.floor(w), height: Math.floor(w / ratio) } }

/** One whole photo, as large as fits: the small picture at once, the sharp one over it when it has come. */
function Shot({ id, picture, box, label, onDrawn, children }: { id: string; picture: Picture | null | undefined; box: Size; label: string; onDrawn?(id: string): void; children?: ReactNode }) {
  const missing = picture === null
  useEffect(() => { if (missing) onDrawn?.(id) }, [missing, id, onDrawn])
  if (missing) {
    return (
      <div className="tb-choose__shot tb-choose__shot--missing" data-photo={id} style={fitIn(4 / 3, box)}>
        <span>{baseName(id)}</span><span className="tb-hint">This photo can&apos;t be shown</span>{children}
      </div>
    )
  }
  if (!picture) return <div className="tb-choose__shot" data-photo={id} />
  return (
    <div className="tb-choose__shot" data-photo={id} style={fitIn(picture.ratio, box)}>
      <img data-shot src={picture.url} alt={label} draggable={false} decoding="sync" onLoad={() => onDrawn?.(id)} onError={() => onDrawn?.(id)} />
      {picture.sharp && <img data-sharp src={picture.sharp} alt="" draggable={false} onError={(e) => { e.currentTarget.hidden = true }} />}
      {children}
    </div>
  )
}

/** How many side by side make the photos largest. */
function columnsFor(ratios: number[], size: Size): number {
  let best = 1, area = 0
  for (let c = 1; c <= ratios.length; c++) {
    const box = cell(c, ratios.length, size), a = ratios.reduce((n, r) => { const f = fitIn(r, box); return n + f.width * f.height }, 0)
    if (a > area) { best = c; area = a }
  }
  return best
}
const cell = (cols: number, n: number, size: Size): Size => {
  const rows = Math.ceil(n / cols)
  return { w: (size.w - GAP * (cols - 1)) / cols, h: (size.h - GAP * (rows - 1)) / rows }
}

function Alike({ ids, chosen, size, picture, onDrawn, onMark, onLarge, numbers, whose }: {
  ids: string[]; chosen: string[]; size: Size; picture(id: string): Picture | null | undefined; onDrawn(id: string): void; onMark(id: string): void; onLarge(id: string): void; numbers: boolean; whose(id: string): string | undefined
}) {
  const cols = columnsFor(ids.map((id) => picture(id)?.ratio ?? 4 / 3), size), box = cell(cols, ids.length, size)
  const held = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null), wasHeld = useRef(false)
  const letGo = () => { if (held.current) clearTimeout(held.current.timer); held.current = null }
  useEffect(() => letGo, [])
  return (
    <div className="tb-choose__alike" role="group" aria-label={`${ids.length} alike photos`} style={{ gridTemplateColumns: `repeat(${cols}, max-content)`, gap: GAP }}>
      {ids.map((id, i) => {
        const on = chosen.includes(id), p = picture(id), frame = fitIn(p?.ratio ?? 4 / 3, box)
        return (
          <div key={id} className={`tb-choose__tile${on ? ' is-on' : ''}`} style={frame}>
            <button type="button" data-photo={id} aria-pressed={on} aria-label={`${baseName(id)}, ${whose(id) ? `from ${whose(id)}, ` : ''}${i + 1} of ${ids.length}`}
              onPointerDown={(e) => {
                wasHeld.current = false; letGo()
                held.current = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { wasHeld.current = true; onLarge(id) }, LONG_PRESS_MS) }
              }}
              onPointerMove={(e) => { if (held.current && Math.hypot(e.clientX - held.current.x, e.clientY - held.current.y) > TAP_SLOP) letGo() }}
              onPointerUp={letGo} onPointerCancel={letGo} onPointerLeave={letGo} onContextMenu={(e) => e.preventDefault()}
              onClick={() => { if (!wasHeld.current) onMark(id); wasHeld.current = false }}>
              <Shot id={id} picture={p} box={box} label="" onDrawn={onDrawn} />
              <WhoTag name={whose(id)} />
            </button>
            {on ? <span className="tb-choose__tag tb-choose__tag--on" aria-hidden="true"><Check className="tb-icon" strokeWidth={3} /> Keep</span>
              : numbers && <span className="tb-choose__tag" aria-hidden="true">{i + 1}</span>}
            <IconButton label={`Show ${baseName(id)} large`} variant="secondary" className="tb-choose__large" icon={<Maximize2 />} onClick={() => onLarge(id)} />
          </div>
        )
      })}
    </div>
  )
}
