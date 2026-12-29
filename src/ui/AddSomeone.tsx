// Someone else's photos: copied from their folder into the trip folder, or in a folder that is in it already, and shown
// under their name. In a trip kept in the browser they are chosen as photos or as a folder, and kept with the others.
// The copying is in platform/friendFolder and platform/copyPhotos; what the book notes of it is only the folder's name.
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { FolderOpen, Images } from 'lucide-react'
import type { MediaItem } from '../core/media'
import { count, throttled } from '../core/progress'
import { LIMITS } from '../core/serialize'
import { daysMoved, folderNameFor, isBelow, isSameFolder, MAX_PEOPLE, MAX_PERSON_NAME, nameFolder, personOf, subfolders, unnameFolder } from '../core/whose'
import { leftWords as leftOutWords, spaceFor, stillToCome, type CopyResult } from '../platform/copyPhotos'
import { canAddTo, canPickFolder, foldName, galleryOnly, hasFolderWriteAccess, PHOTO_ACCEPT, PHOTO_FILES_ACCEPT, pickFriendFolder, pickPhotos, type TripFolder } from '../platform/folder'
import { copyIn, lookAt, type Found, type FriendPhoto } from '../platform/friendFolder'
import { isFull } from '../platform/idbWrite'
import { typeOf, usable, type Incoming, type LeftOut } from '../platform/incoming'
import { keepAwake } from '../platform/keepAwake'
import { getTrip, TripGone } from '../platform/trips'
import { Button, Callout, Modal, ProgressBar } from './kit'
import { guardPress } from './pressGuard'
import { sizeText } from './sizeText'
import { copiedWords, foundWords, isUnchecked, keptWords, leftWords, offerOf, photosOf, wrongDays } from './someoneWords'
import { useBook } from './useBook'

/** Said over the screens after it: what came, and whether there is something new to pick from. */
export interface SomeoneNotice { text: string; came: boolean }

/** Copies photos into the open trip, one kept in the browser; null when it is no more. */
export type KeepPhotos = (files: readonly (File | Incoming)[], opts: { into: string; left?: LeftOut; signal: AbortSignal; onProgress(done: number, total: number): void }) => Promise<CopyResult | null>

interface Props {
  /** The open trip: a folder, or one kept in the browser. */
  folder: TripFolder
  /** The photos as they were scanned, whose cameras have their plain names. */
  scanned: MediaItem[]
  /** The same with their days (see datedItems). */
  items: MediaItem[]
  /** Reads what was copied below a folder of the trip (see useOpening). For a trip in a folder. */
  onCopied?(path: string, knows: (id: string) => boolean): Promise<{ photos: number; fresh: number } | null>
  /** For a trip kept in the browser. */
  onKeep?: KeepPhotos
  /** The book is being saved: copying waits for that. */
  saving: boolean
  /** Opened to change names: it starts at the folders in the trip. */
  atNames?: boolean
  onDone(n: SomeoneNotice): void
  onClose(): void
  returnFocusTo?: RefObject<HTMLElement | null>
}

type Looking = 'listing' | 'reading' | 'comparing' | 'matching'
interface Target { /** As `Ravi/`. */ path: string; /** It is made for them. */ isNew: boolean }
type Step =
  | { at: 'ask' }
  | { at: 'looking'; phase: Looking; done: number; total: number | null }
  | { at: 'found'; found: Found; to: Target; renamed?: boolean }
  | { at: 'inside'; path: string; photos: number }
  /** There is nothing to add, or it failed. */
  | { at: 'said'; text: string }
  | { at: 'copying'; done: number; total: number }
  | { at: 'reading' }

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim()
const plain = (path: string) => path.replace(/\/$/, '')
const why = (e: unknown) => (e instanceof Error ? e.message || e.name : String(e))
const ended = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`)
/** A photo of a friend's folder, on its way into the browser. */
const incoming = ({ relPath, size, file, google }: FriendPhoto): Incoming => ({
  name: relPath.slice(relPath.lastIndexOf('/') + 1), size, type: typeOf(relPath), lastModified: 0, open: file, ...(google ? { google: async () => google } : {}),
})
const LOOKING: Record<Looking, string> = {
  listing: 'Looking for photos…', reading: 'Reading when they were taken…', comparing: 'Looking for photos that came twice…', matching: 'Comparing them with the photos of your trip…',
}

export function AddSomeone({ folder, scanned, items, onCopied, onKeep, saving, atNames = false, onDone, onClose, returnFocusTo }: Props) {
  const { book, applyThroughout, keepDraft } = useBook()
  const folders = book.folders ?? []
  const now = useRef({ book, items, saving })
  now.current = { book, items, saving }
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [step, setStep] = useState<Step>({ at: 'ask' })
  const [undated, setUndated] = useState(false)
  const who = tidy(name), person = folders.find((f) => foldName(f.name) === foldName(who))
  /** As they are called already, whatever the case it was typed in. */
  const called = person?.name ?? who

  const field = useRef<HTMLInputElement>(null), title = useRef<HTMLHeadingElement>(null)
  const isFirst = useRef(true)
  // The button that was pressed is gone with its step.
  useEffect(() => { if (isFirst.current) isFirst.current = false; else title.current?.focus() }, [step.at])

  useEffect(() => {
    const names = atNames && document.getElementById('someone-inside')
    if (names) { names.focus({ preventScroll: true }); names.scrollIntoView?.({ block: 'start' }) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const stop = useRef<AbortController | null>(null)
  /** Which chooser was opened last: some browsers never say that one was closed. */
  const asked = useRef(0)
  useEffect(() => () => { asked.current++; stop.current?.abort() }, [])
  /** One made by hand may have a name that addPhoto refuses. */
  const canCopyTo = (path: string) => !!folder.device || canAddTo(path)
  const toAsk = (problem: string | null = null) => { setProblem(problem); setStep({ at: 'ask' }) }

  function isNamed(): boolean {
    if (!who) { setProblem('Say whose photos they are first.'); field.current?.focus(); return false }
    if (!person && folders.length >= MAX_PEOPLE) { setProblem(`A book can have the names of ${MAX_PEOPLE} people.`); return false }
    if (person && !canCopyTo(person.path)) {
      const part = plain(person.path).split('/').find((s) => !canAddTo(s)) ?? plain(person.path)
      setProblem(`The app can't add photos to "${plain(person.path)}", as not every computer takes that name for a folder. Give the folder a plain name, such as "${plain(folderNameFor(part, []))}", and open the trip again. Its photos stay ${called}'s.`)
      return false
    }
    setProblem(null)
    return true
  }
  const picking = useRef(false)
  async function choose(readOnly = false) {
    if (picking.current || !isNamed()) return
    const turn = ++asked.current
    // Only one of these opens at a time, and it always says when it is closed.
    picking.current = hasFolderWriteAccess() && !readOnly
    try {
      const friend = await pickFriendFolder(readOnly)
      if (turn === asked.current) await look(friend)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) toAsk(`The folder could not be read: ${why(e)}`)
    } finally { picking.current = false }
  }

  /** For a trip kept in the browser: photos, as with "Add photos". `asFiles`: for what a phone's gallery leaves out. */
  async function choosePhotos(asFiles = false) {
    if (!isNamed()) return
    const turn = ++asked.current
    let files: File[]
    try { files = await pickPhotos(asFiles ? PHOTO_FILES_ACCEPT : PHOTO_ACCEPT) } catch { return }
    if (turn !== asked.current) return
    const { photos, left } = usable(files)
    if (photos.length) await keep(photos, 'photos', { left })
    else setStep({ at: 'said', text: ['There are no photos among them that the app can use (JPG, PNG, HEIC or DNG).', leftOutWords(left), 'Nothing was added.'].filter(Boolean).join(' ') })
  }

  async function look(friend: TripFolder) {
    const lies = await folder.relation?.(friend).catch(() => null)
    if (lies === 'same') { setStep({ at: 'said', text: 'That is the folder of this trip itself. Nothing was added.' }); return }
    if (lies === 'holds') { setStep({ at: 'said', text: `The folder of this trip is inside that one, so its photos can't be told apart. Choose the folder that has only ${called}'s photos. Nothing was added.` }); return }
    if (lies) { lookInside(lies.inside); return }
    const c = stop.current = new AbortController(), sleep = keepAwake()
    const say = throttled<Step>((s) => { if (stop.current === c && !c.signal.aborted) setStep(s) }, 100)
    setStep({ at: 'looking', phase: 'listing', done: 0, total: null })
    try {
      const found = await lookAt(friend, folder, now.current.items, {
        offsets: now.current.book.cameraOffsetsMin, signal: c.signal,
        // Then come the photos of the trip, of which nothing is heard until all are compared.
        onProgress: (phase, done, total) => say.push(phase === 'reading' && total !== null && done >= total ? { at: 'looking', phase: 'matching', done: 0, total: null } : { at: 'looking', phase, done, total }),
      })
      const to = await targetNow()
      say.flush()
      if (c.signal.aborted) return
      const more = leftWords(found), n = found.near.photos.length + found.undated.photos.length + found.far.photos.length
      if (!n) {
        setStep({ at: 'said', text: [
          !found.photos ? 'There are no photos the app can use in that folder.'
            : found.photos === 1 ? 'The photo in that folder is in your trip already.' : `All ${photosOf(found.photos)} of that folder are in your trip already.`,
          more, 'Nothing was added.'].filter(Boolean).join(' ') })
        return
      }
      setUndated(false)
      setStep({ at: 'found', found, to })
    } catch (e) {
      say.flush()
      if (!c.signal.aborted) toAsk(`The folder could not be read: ${why(e)}`)
    } finally { sleep() }
  }

  /** Where their photos go: the folder that has their name, or a new one. */
  async function targetNow(): Promise<Target> {
    if (person) return { path: person.path, isNew: false }
    return { path: `${folderNameFor(called, await folder.topNames?.() ?? [])}/`, isNew: true }
  }

  function lookInside(path: string) {
    const photos = scanned.filter((i) => isBelow(i.relPath, path)).length, whose = personOf(path, folders)
    // One further down in a person's folder can be given another name, but is theirs until then.
    const is = whose && (isSameFolder(whose.path, path) || whose === person) ? whose : null
    if (!photos) setStep({ at: 'said', text: 'This folder is inside your trip, and has no photos the app shows. Nothing was added.' })
    else if (is) setStep({ at: 'said', text: `This folder is already in your trip, and its photos are shown as ${is.name}'s.` })
    else if (person) toAsk(`This folder is already in your trip, but ${called}'s photos are in "${plain(person.path)}". Give this one a name of its own.`)
    else setStep({ at: 'inside', path, photos })
  }

  /** Says whose photos are in a folder that is in the trip. The clocks of its cameras stay as they were set. */
  function giveName(path: string, to: string) {
    const then = [...folders.filter((f) => f.path !== path), { path, name: to }]
    const cameras = new Set(scanned.flatMap((i) => (i.camera && personOf(i.relPath, then)?.path === path ? [i.camera] : [])))
    const op = nameFolder(path, to, [...cameras]), moved = daysMoved(scanned, book, op(book))
    applyThroughout(op)
    return moved ? ` ${photosOf(moved)} ${moved === 1 ? 'is' : 'are'} on another day now, or ${moved === 1 ? 'has' : 'have'} none.` : ''
  }

  /** Copying, whichever way: the page stays awake and asks before it is left, and the name is there before the first photo. */
  async function adding(total: number, work: (o: { signal: AbortSignal; onProgress(done: number, total: number): void; flush(): void; name(to: Target): Promise<void>; takeBack(): void }) => Promise<void>) {
    if (now.current.book.photos.length + total > LIMITS.photos) {
      setStep({ at: 'said', text: `A book can have ${count(LIMITS.photos)} photos, and with these it would have more. Nothing was added.` })
      return
    }
    const c = stop.current = new AbortController(), sleep = keepAwake()
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', ask)
    const say = throttled<Step>(setStep, 100)
    let made: string | null = null
    const takeBack = () => { if (made !== null) applyThroughout(unnameFolder(made)) }
    setStep({ at: 'copying', done: 0, total })
    try {
      while (now.current.saving && !c.signal.aborted) await new Promise((r) => setTimeout(r, 50))
      await work({
        signal: c.signal, onProgress: (done, total) => say.push({ at: 'copying', done, total }), flush: () => say.flush(), takeBack,
        async name(to) {
          if (!to.isNew) return
          // Kept before the first photo, so that they are theirs also when the computer stops.
          flushSync(() => applyThroughout(nameFolder(to.path, called, [])))
          made = to.path
          await keepDraft()
        },
      })
    } catch (e) {
      say.flush()
      takeBack()
      // That it was deleted is said over everything (see TripGoneDialog).
      if (e instanceof TripGone) onClose()
      else if (folder.device && isFull(e)) setStep({ at: 'said', text: 'There is no room left in this browser for more photos. Nothing was added.' })
      else setStep({ at: 'said', text: `${ended(why(e))} Nothing was added.` })
    } finally {
      window.removeEventListener('beforeunload', ask)
      sleep()
    }
  }

  /** "Stop" comes where this was pressed: the rest of a double press is not for it. */
  const pressCopy = (e: MouseEvent, files: readonly FriendPhoto[], from: Extract<Step, { at: 'found' }>) => { guardPress(e, { keyTwice: true }); void copy(files, from) }
  const copy = (files: readonly FriendPhoto[], { found, to }: Extract<Step, { at: 'found' }>) => (folder.device ? keep(files.map(incoming), 'folder', { same: found.same })
    : adding(files.length, async ({ signal, onProgress, flush, name, takeBack }) => {
      // Only into the folder that was named on the screen; something of that name may have come since.
      const target = await targetNow()
      if (target.path !== to.path) { setStep({ at: 'found', found, to: target, renamed: true }); return }
      if (signal.aborted) { setStep({ at: 'found', found, to }); return }
      await name(to)
      const r = await copyIn(folder, plain(to.path), files, { others: now.current.book.folders?.map((f) => f.path), signal, onProgress })
      flush()
      setStep({ at: 'reading' })
      const known = new Set(now.current.book.photos.map((p) => p.id))
      const read = r.added.length || isUnchecked(r) ? await onCopied!(to.path, (id) => known.has(id)).catch(() => null) : { photos: 0, fresh: 0 }
      if (!r.added.length && read?.photos === 0) takeBack()
      const { text, came } = copiedWords(called, r, { fresh: read && read.fresh, same: found.same })
      onDone({ text, came: came > 0 && read !== null })
    }))

  /** Into a trip kept in the browser. */
  const keep = (files: readonly (File | Incoming)[], from: 'folder' | 'photos', { left, same }: { left?: LeftOut; same?: number }) =>
    adding(files.length, async ({ signal, onProgress, flush, name, takeBack }) => {
      const coming = stillToCome(files, (await getTrip(folder.device!))?.photos ?? []), room = await spaceFor(coming.reduce((n, f) => n + f.size, 0), coming.length)
      if (!room.could) { setStep({ at: 'said', text: `These photos need ${sizeText(room.needed)}, and this browser has room for ${sizeText(room.free ?? 0)}. Nothing was added.` }); return }
      const to = await targetNow()
      if (signal.aborted) { toAsk(); return }
      await name(to)
      const known = new Set(now.current.book.photos.map((p) => p.id))
      const r = await onKeep!(files, { into: to.path, left, signal, onProgress }).catch(async (e: unknown): Promise<{ kept: number; e: unknown }> => {
        const n: number | undefined = e instanceof TripGone ? 0 : (await getTrip(folder.device!).catch(() => null))?.photos.filter((p) => p.relPath.startsWith(to.path) && !known.has(p.relPath)).length
        if (!n) throw e
        return { kept: n, e }
      })
      if (!r) { flush(); takeBack(); onClose(); return }
      if ('kept' in r) {
        // What came is theirs, so the name stays.
        flush()
        setStep({ at: 'said', text: `${ended(why(r.e))} ${photosOf(r.kept)} from ${called} ${r.kept === 1 ? 'was' : 'were'} added before that. Open the trip again to see ${r.kept === 1 ? 'it' : 'them'}.` })
        return
      }
      flush()
      if (!r.added.length) takeBack()
      const { text, came } = keptWords(called, r, { again: from, same })
      onDone({ text, came: came > 0 })
    })

  const leave = () => {
    if (step.at === 'looking') { stop.current?.abort(); toAsk() }
    else if (step.at === 'copying') stop.current?.abort()
    else if (step.at !== 'reading') onClose()
  }
  const whose = who ? `${called}'s` : 'their'
  /** `about`: the id of what is said below it, read with it when it gets the focus. */
  const heading = (text: string, about?: string) => <h2 id="someone-title" ref={title} tabIndex={-1} aria-describedby={about}>{text}</h2>

  function body(): ReactNode {
    if (step.at === 'ask') {
      return (
        <>
          {heading('Add someone\'s photos')}
          {folder.addPhoto || folder.device ? (
            <>
              <form className="tb-someone" onSubmit={(e) => { e.preventDefault(); void (folder.device ? choosePhotos() : choose()) }}>
                <label className="tb-newtrip__name">Whose photos are they?
                  <input ref={field} className="tb-input" value={name} maxLength={MAX_PERSON_NAME} autoComplete="off" aria-invalid={!!problem && !who} onChange={(e) => { setName(e.target.value); setProblem(null) }} />
                </label>
                <Offered names={[...folders.map((f) => f.name), ...book.crew.map((c) => tidy(c.name))]} chosen={who} onChoose={(n) => { setName(n); setProblem(null) }} />
                {person && canCopyTo(person.path) && <p role="status">Add to {called}&apos;s photos? {folder.device ? 'They are shown together.' : <>They go into the same folder, &quot;{plain(person.path)}&quot;.</>}</p>}
                <p className="tb-hint">{folder.device
                  ? `Then choose their photos. Copies are kept in this browser, beside the others of this trip.${canPickFolder() ? ' Of a folder you see first what is in it.' : ''}`
                  : 'Then choose their folder, on a USB stick, a shared drive or this computer. You see what is in it before anything is copied.'}</p>
                {problem && <Callout tone="error">{problem}</Callout>}
                {folder.device && <Button variant="primary" type="submit" icon={<Images />} className="tb-someone__choose">Choose {whose} photos</Button>}
                {folder.device && galleryOnly() && <Button className="tb-someone__choose" onClick={() => void choosePhotos(true)}>Choose from files</Button>}
                {(!folder.device || canPickFolder()) && <Button variant={folder.device ? 'secondary' : 'primary'} type={folder.device ? 'button' : 'submit'} icon={<FolderOpen />} className="tb-someone__choose" onClick={folder.device ? () => void choose() : undefined}>Choose {whose} folder</Button>}
                {hasFolderWriteAccess() && <Button variant="ghost" size="sm" className="tb-start__readonly" onClick={() => void choose(true)}>Can&apos;t choose the folder? Try another way</Button>}
              </form>
            </>
          ) : (
            <div className="tb-someone">
              <p>The app can only read this trip&apos;s folder here, so it can&apos;t copy photos into it. You can do it by hand:</p>
              <ol className="tb-someone__steps">
                <li>Copy their folder, such as &quot;Ravi&quot;, into &quot;{folder.name}&quot;.</li>
                <li>Open the trip again.</li>
                <li>Come back here, and name the folder below.</li>
              </ol>
            </div>
          )}
          <FoldersInside scanned={scanned} onName={giveName} />
          <div className="tb-dialog-actions"><Button onClick={onClose}>Close</Button></div>
        </>
      )
    }
    if (step.at === 'looking') {
      const { phase, done, total } = step, far = total === null ? (phase === 'listing' && done > 0 ? `${count(done)} found` : null) : `${count(done)} of ${count(total)}`
      return (
        <>
          {heading(`Looking at ${called}'s folder`)}
          <ProgressBar label={`Looking at ${called}'s folder`} value={total ? (done / total) * 100 : null} valueText={far ?? LOOKING[phase]} />
          <p className="tb-hint tb-someone__far"><span role="status">{LOOKING[phase]}</span> {far}</p>
          <div className="tb-dialog-actions"><Button onClick={leave}>Cancel</Button></div>
        </>
      )
    }
    if (step.at === 'found') {
      const { found, to } = step, offer = offerOf(found, undated), left = leftWords(found), wrong = wrongDays(found)
      return (
        <>
          {heading(`${called}'s photos`, 'someone-about')}
          <div className="tb-someone">
            <div id="someone-about" className="tb-someone">
              <p>{foundWords(called, found)}</p>
              {wrong && <Callout tone="info">If {called}&apos;s camera had the wrong date, copy all and correct it under Camera clocks.</Callout>}
              {step.renamed && <Callout tone="warning">Something in your trip folder has that name by now, so the folder has another one. Nothing is copied yet.</Callout>}
              <p>They are copied into {folder.device ? 'this browser' : <strong>&quot;{folder.name}/{plain(to.path)}&quot;</strong>} ({offer.size}){folder.device ? ', beside the other photos of this trip' : ''}. {called}&apos;s own folder is not changed.</p>
              {left && <p className="tb-hint">{left}</p>}
            </div>
            {offer.undated > 0 && (
              <label className="tb-someone__also">
                <input type="checkbox" checked={undated} onChange={(e) => setUndated(e.target.checked)} />
                <span>Also the {count(offer.undated)} without a date</span>
              </label>
            )}
          </div>
          <div className="tb-dialog-actions">
            <Button onClick={onClose}>Cancel</Button>
            {offer.all && <Button variant={offer.main && !wrong ? 'secondary' : 'primary'} onClick={(e) => pressCopy(e, offer.all!.files, step)}>{offer.all.label}</Button>}
            {offer.main && <Button variant={wrong ? 'secondary' : 'primary'} onClick={(e) => pressCopy(e, offer.main!.files, step)}>{offer.main.label}</Button>}
          </div>
        </>
      )
    }
    if (step.at === 'inside') {
      const { path, photos } = step
      return (
        <>
          {heading('This folder is already in your trip', 'someone-about')}
          <p id="someone-about">Show its {photosOf(photos)} as {called}&apos;s? They stay where they are, in &quot;{plain(path)}&quot;.</p>
          <div className="tb-dialog-actions">
            <Button onClick={() => toAsk()}>Cancel</Button>
            <Button variant="primary" onClick={() => { const moved = giveName(path, called); onDone({ text: `${photosOf(photos)} ${photos === 1 ? 'is' : 'are'} shown as ${called}'s.${moved}`, came: false }) }}>Show as {called}&apos;s</Button>
          </div>
        </>
      )
    }
    if (step.at === 'said') {
      return (
        <>
          {heading(`${called}'s photos`, 'someone-about')}
          <p id="someone-about" role="status">{step.text}</p>
          <div className="tb-dialog-actions">
            <Button onClick={() => toAsk()}>{folder.device ? 'Choose again' : 'Choose another folder'}</Button>
            <Button variant="primary" onClick={onClose}>Close</Button>
          </div>
        </>
      )
    }
    const { done, total } = step.at === 'copying' ? step : { done: 0, total: 0 }
    return (
      <>
        {heading(`Adding ${called}'s photos`)}
        <ProgressBar label={`Adding ${called}'s photos`} value={done ? (done / total) * 100 : null} valueText={done ? `${count(done)} of ${photosOf(total)}` : 'Getting ready'} />
        <p role="status" className="tb-hint" style={{ marginTop: 8 }}>
          {step.at === 'reading' ? 'Reading the photos that came…' : done ? `${count(done)} of ${photosOf(total)} copied. Keep this page open until it's done.` : 'Looking which of them are in your trip already…'}
        </p>
        {step.at === 'copying' && <div className="tb-dialog-actions"><Button onClick={leave}>Stop</Button></div>}
      </>
    )
  }

  return <Modal labelledBy="someone-title" className="tb-someone-dialog" data-testid="someone" onClose={leave} returnFocusTo={returnFocusTo}>{body()}</Modal>
}

/** Names there are already, to press instead of typing. */
function Offered({ names, chosen, onChoose }: { names: string[]; chosen: string; onChoose(name: string): void }) {
  const all = [...new Map(names.filter(Boolean).map((n) => [foldName(n), n])).values()]
  if (!all.length) return null
  return (
    <div className="tb-someone__names" role="group" aria-label="Names you have used">
      {all.map((n) => <button key={n} type="button" className="tb-people__one" aria-pressed={foldName(n) === foldName(chosen)} onClick={() => onChoose(n)}><span className="tb-people__name">{n}</span></button>)}
    </div>
  )
}

/** The folders in the trip that hold photos, and whose they are: here a name is given, changed and taken away. */
function FoldersInside({ scanned, onName }: { scanned: MediaItem[]; /** Gives the name, and returns what is to be said of photos that changed their day by it. */ onName(path: string, name: string): string }) {
  const { book, applyThroughout } = useBook()
  const folders = book.folders ?? []
  const [editing, setEditing] = useState<{ path: string; text: string; problem?: string; /** So many photos change their day when the name goes: asked first. */ moved?: number; /** Its cameras have a clock correction, which goes too. */ clock?: boolean } | null>(null)
  const [said, setSaid] = useState('')
  const list = useRef<HTMLUListElement>(null), focusOn = useRef<string | null>(null)
  useEffect(() => {
    const path = focusOn.current
    if (path === null) return
    focusOn.current = null
    // A folder further down is no longer listed once it has no name.
    const buttons = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-folder]') ?? [])
    ;(buttons.find((b) => b.dataset.folder === path) ?? buttons[0])?.focus()
  })
  // By the path in the book, where one has a name.
  const tops = subfolders(scanned).map((t) => ({ ...t, path: folders.find((f) => isSameFolder(f.path, t.path))?.path ?? t.path }))
  const rows = [...tops, ...folders.filter((f) => !tops.some((t) => t.path === f.path)).map((f) => ({ path: f.path, count: scanned.filter((i) => isBelow(i.relPath, f.path)).length }))]
    .sort((a, b) => a.path.localeCompare(b.path))
  if (!rows.length) return null

  const close = (path: string) => { focusOn.current = path; setEditing(null) }
  function save() {
    const { path, text } = editing!, name = tidy(text), other = folders.find((f) => f.path !== path && foldName(f.name) === foldName(name))
    if (!name) { setEditing({ ...editing!, problem: 'Type a name first.' }); return }
    if (other) { setEditing({ ...editing!, problem: `${other.name}'s photos are in "${plain(other.path)}". Choose another name.` }); return }
    if (folders.length >= MAX_PEOPLE && !folders.some((f) => f.path === path)) { setEditing({ ...editing!, problem: `A book can have the names of ${MAX_PEOPLE} people.` }); return }
    const moved = onName(path, name)
    setSaid(`The photos in "${plain(path)}" are shown as ${name}'s.${moved}`)
    close(path)
  }
  function takeAway(path: string, name: string, moved = 0, clock = false) {
    applyThroughout(unnameFolder(path))
    setSaid(`${name}'s name is taken away. The photos stay.${!moved ? '' : clock ? ` ${photosOf(moved)} ${moved === 1 ? 'is' : 'are'} on another day now.` : ` ${photosOf(moved)} moved to another day or got one.`}`)
    close(path)
  }
  function askToTake(path: string, name: string) {
    const moved = daysMoved(scanned, book, unnameFolder(path)(book))
    if (moved) setEditing({ path, text: name, moved, clock: Object.keys(book.cameraOffsetsMin).some((c) => personOf(c, folders)?.path === path) })
    else takeAway(path, name)
  }
  return (
    <section className="tb-someone__inside" aria-labelledby="someone-inside">
      <h3 id="someone-inside" tabIndex={-1}>Folders in your trip</h3>
      <p className="tb-hint">Is one of them someone&apos;s? Say whose, and their photos are shown under that name.</p>
      <ul ref={list} className="tb-versions__list">
        {rows.map(({ path, count: n }) => {
          const f = folders.find((x) => x.path === path)
          if (f && editing?.path === path && editing.moved) {
            const { moved, clock } = editing, move = moved === 1 ? 'moves' : 'move'
            return (
              <li key={path} className="tb-versions__row" data-own-escape onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(path) } }}>
                <div className="tb-someone__edit" role="group" aria-labelledby="someone-take">
                  <p id="someone-take">{clock ? `The clock correction of ${f.name}'s camera goes with the name, so ${photosOf(moved)} ${move} to another day.` : `Without the name, ${photosOf(moved)} ${move} to another day or ${moved === 1 ? 'gets' : 'get'} one.`} The photos stay. Take the name away?</p>
                  <div className="tb-row">
                    <Button size="sm" autoFocus onClick={() => close(path)}>Keep it</Button>
                    <Button size="sm" variant="danger" onClick={() => takeAway(path, f.name, moved, clock)}>Take it away</Button>
                  </div>
                </div>
              </li>
            )
          }
          if (editing?.path === path) {
            return (
              <li key={path} className="tb-versions__row" data-own-escape onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(path) } }}>
                <form className="tb-someone__edit" onSubmit={(e) => { e.preventDefault(); save() }}>
                  <label>Whose photos are in &quot;{plain(path)}&quot;?
                    <input className="tb-input" autoFocus value={editing.text} maxLength={MAX_PERSON_NAME} autoComplete="off" aria-invalid={!!editing.problem} onFocus={(e) => { e.target.select(); e.target.form?.scrollIntoView?.({ block: 'nearest' }) }} onChange={(e) => setEditing({ path, text: e.target.value })} />
                  </label>
                  {editing.problem && <p role="alert" className="tb-pick__error">{editing.problem}</p>}
                  <div className="tb-row">
                    <Button size="sm" variant="primary" type="submit">Use this name</Button>
                    <Button size="sm" onClick={() => close(path)}>Cancel</Button>
                    {f && <Button size="sm" variant="ghost" onClick={() => askToTake(path, f.name)}>Take the name away</Button>}
                  </div>
                </form>
              </li>
            )
          }
          return (
            <li key={path} className="tb-versions__row" data-testid="trip-folder">
              <span className="tb-versions__what">{f && f.name !== plain(path) ? <><strong>{f.name}</strong> ({plain(path)})</> : f ? <strong>{f.name}</strong> : plain(path)}, {photosOf(n)}</span>
              <Button size="sm" data-folder={path} aria-label={f ? `Change the name ${f.name}` : `Say whose photos are in ${plain(path)}`}
                onClick={() => { setSaid(''); setEditing({ path, text: f?.name ?? plain(path).slice(plain(path).lastIndexOf('/') + 1).slice(0, MAX_PERSON_NAME) }) }}>{f ? 'Change' : 'Whose?'}</Button>
            </li>
          )
        })}
      </ul>
      <p role="status" className="tb-hint">{said}</p>
    </section>
  )
}
