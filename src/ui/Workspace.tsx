// The screens of an open trip: Pick -> Crew <-> Edit -> Export, as a step bar once there is a book. Lives inside a
// BookProvider and owns what spans screens: the per-day pick target, auto-picking when the
// thumbnails finish, and (re)building the layout.
import { CreditsButton, CreditsDialog } from './CreditsLink'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { digest, reminderDue } from '../core/backup'
import { autoLayout } from '../core/layout/autoLayout'
import { dayOf, groupByDay, type MediaItem } from '../core/media'
import { spreadOf } from '../core/layout/spreads'
import type { Book } from '../core/model'
import type { Clip } from '../core/clipboard'
import { begun, hasUnsure, noteUnsure, perDayOf, rePick, settledIn } from '../core/choose'
import { setTrim, type ApplyOptions } from '../core/ops'
import { withPhotos } from '../core/serialize'
import { datedItems } from '../core/photoDates'
import { withPeople } from '../core/whose'
import { offered, stoodInFor } from '../core/google/standIns'
import { namePhotos, needsPlaces } from '../core/places'
import type { PrintIssue } from '../core/printCheck'
import type { Features } from '../core/score'
import type { TripFolder } from '../platform/folder'
import { isDeleted } from '../platform/store'
import { useOffline } from '../offline/page'
import { askToKeepStorage } from '../platform/keepStorage'
import { loadPlaces } from '../platform/places'
import { useArrangement } from './arrangement'
import { AssetContext, type AssetSource } from './assets'
import { FRIENDS_NOTES_WARNING, hasFriendNotes } from '../core/friendNotes'
import { WRITING_WARNING, hasWriting } from '../core/prompts'
import { BackupLine } from './BackupLine'
import { ConfirmDialog } from './ConfirmDialog'
import { CrewScreen } from './CrewScreen'
import { Editor } from './Editor/Editor'
import { NEW_DIARY } from './Editor/PasteDiary'
import { ExportScreen } from './ExportScreen'
import { MoreMenu, StepMenu } from './HeaderMenus'
import { MAX_PER_DAY, MIN_PER_DAY, PICKS_PER_DAY, PickScreen } from './PickScreen'
import { X } from 'lucide-react'
import { Button, IconButton, Stepper } from './kit'
import { pickedByHand } from './oldPicks'
import { AddSomeone, type KeepPhotos, type SomeoneNotice } from './AddSomeone'
import { PartNote } from './PartNote'
import { PlaceNote } from './PlaceNote'
import { RelinkSummary, type RelinkInfo } from './RelinkSummary'
import { SaveControls, useSaveWords } from './SaveControls'
import { UndoRedo } from './UndoRedo'
import { UpdateLine } from './UpdateLine'
import { VersionsDialog } from './VersionsDialog'
import { useBook } from './useBook'

type Tab = 'pick' | 'crew' | 'edit' | 'export'

/** How long Build waits for the place list before laying out without (the names still arrive later). */
export const PLACES_WAIT_MS = 5000

interface Props {
  assets: AssetSource
  /** As they were scanned: whose they are and which day they count for is worked out here. */
  items: MediaItem[]
  videos: string[]
  /** Per-photo score features; filled in as thumbnails arrive. */
  features: Map<string, Features>
  phase: 'scanning' | 'thumbnails' | 'done'
  /** Pick for the user once the thumbnails are done (a new book, not a continued one). */
  autoPick: boolean
  onChangeFolder(): void
  /** Back to the start screen from a folder, in a window where nothing else leads there. */
  onStart?(): void
  status: ReactNode
  /** Where exports are written (when writable) and user stickers are read from. */
  folder?: TripFolder | null
  folderKey?: string
  /** The book was continued from the browser's own copy. */
  continued?: boolean
  /** The screen it opens at, when it has pages; Edit by default. */
  startAt?: Tab
  /** Photos found again, or still missing, after opening a saved book. */
  relink?: RelinkInfo | null
  /** What came of copying the photos in. */
  notice?: string | null
  onNoticeClose?(): void
  /** Chooses more photos for this trip. */
  onAddPhotos?(): void
  onAddFiles?(): void
  /** The same from zips of Google Photos. */
  onAddZip?(): void
  /** Reads a folder of the open trip folder again after a friend's photos were copied into it (see useOpening). */
  onCopied?(path: string, knows: (id: string) => boolean): Promise<{ photos: number; fresh: number } | null>
  /** Copies photos into the open trip, where it is kept in the browser (see useOpening.addPhotos). */
  onKeep?: KeepPhotos
}

/**
 * Slider start: the most photos the app picked on any one day, so a continued book shows what it was built with. Those the
 * person kept or put on a day are not the slider's (see perDayOf, which tells more once the photos are read).
 */
function savedPerDay(items: MediaItem[], book: Book): number {
  const settled = settledIn(book), set = new Set(book.picks.filter((id) => !settled.has(id)))
  if (!set.size) return PICKS_PER_DAY
  const most = Math.max(0, ...groupByDay(items.filter((i) => set.has(i.id)), book.cameraOffsetsMin).filter((g) => g.date !== 'undated').map((g) => g.items.length))
  return most ? Math.min(MAX_PER_DAY, Math.max(MIN_PER_DAY, most)) : PICKS_PER_DAY
}

/** What is known of the picks of a book that was opened or restored. */
interface OfPicks {
  /** As it was then. */
  opened: Book
  /** Where the slider starts until more is known. */
  start: number
  /** It came before the photos had been read. */
  early: boolean
  /** How many a day they were made at, and whether some may have been changed by hand before the book noted that. */
  judged?: { told: number; oldPicks: boolean }
}

export function Workspace({ assets, items: raw, videos, features, phase, autoPick, onChangeFolder, onStart, status, folder = null, folderKey = '', continued = false, startAt = 'edit', relink = null, notice = null, onNoticeClose, onAddPhotos, onAddFiles, onAddZip, onCopied, onKeep }: Props) {
  const { book, origin, apply, applyThroughout, rewriteQuiet, keepVersion, backup, closeReminder, canSaveProject, projectError, projectState, keepDraft } = useBook()
  const { size } = useArrangement()
  const compact = size !== 'wide'
  // A trip kept in the browser has no folder to change: its way out is to the list of them.
  const leaving = folder?.device ? 'Your trips' : 'Change folder'
  // Its draft is all there is of its book, so it is not left before that is kept, or the person says so.
  const [askLeave, setAskLeave] = useState<(() => void) | null>(null)
  const leaveBy = (way: () => void) => void keepDraft().then((kept) => { if (kept) way(); else if (!isDeleted(folderKey)) setAskLeave(() => way) }) // of a deleted trip, App says so
  const leave = () => (folder?.device ? leaveBy(onChangeFolder) : onChangeFolder())
  // Leaving ends a running export, so that is asked about before anything else. The button gets the focus back.
  const [exporting, setExporting] = useState(false)
  const [askStop, setAskStop] = useState<'folder' | 'start' | null>(null)
  const folderButton = useRef<HTMLButtonElement>(null), startButton = useRef<HTMLButtonElement>(null)
  const wayOut = useRef<'folder' | 'start'>('folder')
  const goOut = () => (wayOut.current === 'start' ? leaveBy(onStart!) : leave())
  const toWayOut = () => ((wayOut.current === 'start' ? startButton : folderButton).current ?? moreButton.current)?.focus()
  const leaveFor = (to: 'folder' | 'start') => { wayOut.current = to; if (exporting) setAskStop(to); else goOut() }
  const saveWords = useSaveWords(!!folder?.canWrite)
  // Every screen and every build gets the photos on the days they count for (see photoDates), not only as scanned.
  const scanned = useMemo(() => withPeople(raw, book.folders), [raw, book.folders])
  const items = useMemo(() => datedItems(scanned, book), [scanned, book.photos, book.picks, book.cameraOffsetsMin]) // eslint-disable-line react-hooks/exhaustive-deps
  // Photos added while the trip is open are known to the book, and to every step back, without being a change to it.
  // In a folder they come with a name that was given, so that is one, and is kept. What a folder has at opening is known.
  const atOpening = useRef(raw)
  useLayoutEffect(() => {
    if (folder?.device) rewriteQuiet((b) => withPhotos(b, raw))
    else if (raw !== atOpening.current) applyThroughout((b) => withPhotos(b, raw))
  }, [raw]) // eslint-disable-line react-hooks/exhaustive-deps
  const itemsFor = (b: Book) => offered(datedItems(scanned, b), b.picks)
  // To choose from: without the photos another version stands in for (see standIns). Every other screen knows them all.
  const choices = useMemo(() => offered(items, book.picks), [items, book.picks])
  const others = useMemo(() => stoodInFor(items, book.picks), [items, book.picks])
  const friendsNotesWarning = (hasFriendNotes(book) ? FRIENDS_NOTES_WARNING : '') + (hasWriting(book) ? WRITING_WARNING : '')
  const picks = new Set(book.picks)
  const noDate = items.filter((i) => picks.has(i.id) && dayOf(i, book.cameraOffsetsMin) === null).length
  const noDateWarning = noDate ? ` ${noDate} picked ${noDate === 1 ? 'photo has no date and is' : 'photos have no date and are'} left out; put ${noDate === 1 ? 'it' : 'them'} on a day first to keep ${noDate === 1 ? 'it' : 'them'}.` : ''
  const hasPages = book.pages.length > 0
  const [chosen, setTab] = useState<Tab>(hasPages ? startAt : 'pick')
  // Undoing the build leaves no pages: fall back to Pick rather than render nothing.
  const tab: Tab = (chosen === 'edit' || chosen === 'export') && !hasPages ? 'pick' : chosen
  /** Where the slider was moved to, by `origin`. */
  const [moved, setMoved] = useState<Record<number, number>>({})
  const [spread, setSpread] = useState(0)
  const [clip, setClip] = useState<Clip | null>(null) // what was copied in the editor, kept while other screens are shown
  const diary = useRef(NEW_DIARY) // likewise what was pasted in, and what was chosen about it
  const [page, setPage] = useState<number | undefined>(undefined) // the page last used, where one is shown at a time
  // Where "Show me" sends Edit (the page, and the element to select if any); cleared once handed over, so a later
  // visit to Edit starts unselected.
  const [showSelection, setShowSelection] = useState<{ pageId: string; elId: string | null } | null>(null)
  useEffect(() => { if (tab === 'edit' && showSelection) setShowSelection(null) }, [tab, showSelection])
  const [confirmRebuild, setConfirmRebuild] = useState(false)
  const [pendingTrim, setPendingTrim] = useState<Book['trim'] | null>(null)
  const [exportOpened, setExportOpened] = useState(false)
  if (tab === 'export' && !exportOpened) setExportOpened(true)
  const busy = phase !== 'done'
  const [versionsOpen, setVersionsOpen] = useState(false)
  const versionsButton = useRef<HTMLButtonElement>(null)
  const [creditsOpen, setCreditsOpen] = useState(false)
  const creditsButton = useRef<HTMLButtonElement>(null)
  // On a phone or tablet both are in this menu. The window may have changed since a dialog was opened, so the button to
  // give the focus back to is whichever is there when it closes.
  const moreButton = useRef<HTMLButtonElement>(null)
  const creditsOpener = useMemo(() => ({ get current() { return creditsButton.current ?? moreButton.current } }), [])
  // A restore's relink notice replaces the one from opening; the counter remounts it so a dismissed notice shows again.
  const [restored, setRestored] = useState<{ info: RelinkInfo | null; n: number } | null>(null)
  const relinkShown = restored ? restored.info : relink

  // The slider gets its own merge key so dragging it is one undo step, separate from the auto-pick. A photo can owe its
  // day to being picked (see datedItems): those picked since the book was opened stay in the running, so that sliding
  // back finds again what sliding down left out.
  const oncePicked = useRef(new Set<string>())
  useEffect(() => { for (const id of book.picks) oncePicked.current.add(id) }, [book.picks])
  const inTheRunning = () => offered(datedItems(scanned, { ...book, picks: [...new Set([...book.picks, ...oncePicked.current])] }), book.picks)
  const slide = (n: number, opts: ApplyOptions = { mergeKey: 'repick-slider' }) => {
    apply(rePick(inTheRunning(), features, n), opts)
    setMoved((m) => ({ ...m, [origin]: n }))
  }
  // What is known of the picks goes by the book they are in: the opened one, or a version restored since (`origin`), as
  // Undo and Redo lead from one to the other. Each is judged once, when the photos have been read: those added after that
  // were not there when the picks were made.
  const [isRead, setIsRead] = useState(phase === 'done')
  if (phase === 'done' && !isRead) setIsRead(true)
  const ofPicks = useRef(new Map<number, OfPicks>())
  if (!ofPicks.current.has(origin)) ofPicks.current.set(origin, { opened: book, start: savedPerDay(items, book), early: !isRead })
  const known = ofPicks.current.get(origin)!
  // A new book has no picks yet: the app makes them.
  const isNew = (o: number) => autoPick && o === 0
  if (isRead) for (const [o, k] of ofPicks.current) if (!k.judged) {
    // A photo may have been tapped before that: the picks are looked at as they were at opening.
    const { opened } = k, now = o === origin ? book : withPhotos(opened, raw)
    const b = begun(opened) || !begun(now) ? now : { ...now, picks: opened.picks, choosing: undefined, photos: now.photos.map((p) => ({ ...p, decided: undefined })) }
    const its = o === origin ? choices : itemsFor(b)
    const told = moved[o] ?? (isNew(o) ? k.start : perDayOf(its, features, now, k.start, [MIN_PER_DAY, MAX_PER_DAY]))
    k.judged = { told, oldPicks: !isNew(o) && (hasUnsure(b) || pickedByHand(its, features, told, b)) }
  }
  const perDay = moved[origin] ?? known.judged?.told ?? known.start
  // Said beside the slider until it is moved: it replaces what was picked by hand before decisions were noted.
  const oldPicks = !!known.judged?.oldPicks && moved[origin] === undefined

  // A friend's photos: adding them, and what came of it, with the way to have them among the picks.
  const [someoneOpen, setSomeoneOpen] = useState<'add' | 'names' | null>(null)
  const someoneButton = useRef<HTMLButtonElement>(null)
  const [someone, setSomeone] = useState<SomeoneNotice | null>(null)
  const someoneText = useRef<HTMLParagraphElement>(null)
  // When it closes the focus goes to what came of it, as the button is out of use while new photos are read; else to the
  // button it was opened from, which is gone when the last name is.
  const someoneFrom = useRef<HTMLElement | null>(null)
  const someoneBack = useMemo(() => ({ get current() { return someoneText.current ?? (someoneFrom.current?.isConnected ? someoneFrom.current : someoneButton.current) } }), [])
  // Picks changed by hand before the book noted that can't be told from the app's: until the slider has replaced them all
  // of them stay, also when that was undone. The book notes them with the first change after which it could not be told
  // any more that it is from before: a decision, a goal, or these picks among new ones.
  useEffect(() => {
    if (!isRead) return
    // Where that came before the photos had been read.
    applyThroughout((b, o) => {
      const k = ofPicks.current.get(o)
      return k?.judged?.oldPicks && begun(b) && !begun(k.opened) && !hasUnsure(b) ? noteUnsure(b, k.opened.picks) : b
    })
  }, [isRead]) // eslint-disable-line react-hooks/exhaustive-deps
  const noteOld = (b: Book, o = origin): Book => {
    const k = ofPicks.current.get(o)
    if (!k?.judged?.oldPicks || begun(b) || hasUnsure(b)) return b
    const has = new Set(b.picks)
    return moved[o] === undefined || k.opened.picks.every((id) => has.has(id)) ? noteUnsure(b) : b
  }
  function pickAgain() {
    const noted = noteOld(book)
    if (hasUnsure(noted)) {
      const next = rePick(inTheRunning(), features, perDay, { keepUnsure: true })(noted), now = new Set(next.picks)
      const more = next.picks.some((id) => !picks.has(id)), all = book.picks.every((id) => now.has(id))
      if (more) apply(() => next)
      someoneText.current?.focus()
      setSomeone({ text: more ? `Picked again: ${all ? 'all your picks stayed, and the best photos were added where a day has room.' : 'the best photos of each day. Your picks from before stayed, and so did what you chose since.'}` : 'No day has room for more, so your picks stayed as they are. To add a photo, press it.', came: false })
      return
    }
    slide(perDay, {}) // a step of its own
    someoneText.current?.focus() // the button goes
    setSomeone({ text: 'Picked again: the best photos of each day, and one of each person where a day has room. What you chose yourself stayed.', came: false })
  }

  // A version restored before that is not picked over, unless it has none. The new book it took the place of gets its picks
  // all the same, where Undo finds it: picking there only when Undo is pressed would be an edit, and Redo would lose the version.
  const picked = useRef(new Set<number>())
  useEffect(() => {
    if (!autoPick || phase !== 'done') return
    const first = ofPicks.current.get(0)?.judged
    if (origin && first && !picked.current.has(0)) {
      picked.current.add(0)
      applyThroughout((b, o) => (o === 0 ? rePick(itemsFor(b), features, first.told)(b) : b))
    }
    if (picked.current.has(origin) || (origin && (!known.early || known.opened.picks.length))) return
    picked.current.add(origin)
    // Photos put on a day, or decided on, while the thumbnails were still arriving stay as they are.
    apply((b) => rePick(itemsFor(b), features, perDay)(b))
  }) // eslint-disable-line react-hooks/exhaustive-deps

  // Photo place names, looked up once the trip's photos are read (a new scan or a reopened book). Opening is not an
  // edit: the names go in without an undo step and leave a saved book saved.
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const placesFor = useRef(-1) // looked up for so many photos; more may be added
  const placesPending = useRef<Promise<void> | null>(null)
  useEffect(() => {
    if (placesFor.current === items.length || !needsPlaces(book, items)) return
    placesFor.current = items.length
    const pending = loadPlaces().then((index) => {
      if (index && live.current) rewriteQuiet((b) => namePhotos(b, items, index))
    }).finally(() => { if (placesPending.current === pending) placesPending.current = null })
    placesPending.current = pending
  }, [items]) // eslint-disable-line react-hooks/exhaustive-deps
  const [findingPlaces, setFindingPlaces] = useState(false)

  // The line that a book is only in the browser: comes when one is continued from there or built, never while someone
  // works, and only where Save downloads. Once closed it stays away while the book is open.
  const downloads = canSaveProject && !folder?.canWrite
  const [lineSince, setLineSince] = useState(() => (downloads && continued && reminderDue(backup, digest(book)) ? Date.now() : null))
  const lineClosed = useRef(false)
  const backupNow = useRef(backup) // a build may wait for the place names, and be saved meanwhile
  backupNow.current = backup
  const downloadedAt = lineSince !== null && backup.copy?.by === 'download' && backup.copy.at && Date.parse(backup.copy.at) >= lineSince ? backup.copy.at : null
  const lineDone = useRef(false)
  lineDone.current = downloadedAt !== null
  useLayoutEffect(() => { if (lineDone.current) setLineSince(null) }, [tab])

  // The line that a new version is ready. It comes as a trip or a screen opens, or while the app is out of sight; never
  // beside the one above, which goes first; and once closed not again, as the next start uses the new version anyway.
  const { update } = useOffline()
  const [updateLine, setUpdateLine] = useState<'none' | 'shown' | 'closed'>('none')
  const showUpdate = () => { if (update) setUpdateLine((l) => (l === 'closed' ? l : 'shown')) }
  useLayoutEffect(showUpdate, [tab]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') showUpdate() }
    onHide()
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [update]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Lays out once the place names are in, waiting at most PLACES_WAIT_MS; at once when none are being looked up. */
  async function layOutAfterPlaces(layout: () => void) {
    void askToKeepStorage() // in the click that builds
    const pending = placesPending.current
    if (pending) {
      setFindingPlaces(true)
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([pending, new Promise<void>((r) => { timer = setTimeout(r, PLACES_WAIT_MS) })])
      clearTimeout(timer)
      if (!live.current) return
      setFindingPlaces(false)
    }
    layout()
    // The pages just laid out are in no copy yet.
    if (downloads && !lineClosed.current && reminderDue(backupNow.current, '')) setLineSince(Date.now())
  }

  function build() {
    setConfirmRebuild(false)
    // A rebuild replaces pages the user may have edited: keep them as a version first. A first build has none.
    const rebuild = hasPages
    void layOutAfterPlaces(() => {
      if (rebuild) void keepVersion('before-build')
      apply((b) => autoLayout(b, itemsFor(b), features)) // as the book is now: dates may have been set meanwhile
      setSpread(0)
      setTab('edit')
    })
  }

  // Before the first build the size is just a setting. Once pages exist they were laid out for the old size,
  // so a different size means laying them out again: ask, then do both as one undo step.
  function changeTrim(t: Book['trim']) {
    if (!hasPages || (t.w === book.trim.w && t.h === book.trim.h)) apply(setTrim(t))
    else setPendingTrim(t)
  }
  function rebuildAtNewSize() {
    const t = pendingTrim
    setPendingTrim(null)
    if (!t) return
    void layOutAfterPlaces(() => {
      void keepVersion('before-page-size')
      apply((b) => autoLayout(setTrim(t)(b), itemsFor(b), features))
      setSpread(0)
      setTab('edit')
    })
  }

  function showIssue(issue: PrintIssue) {
    const i = book.pages.findIndex((p) => p.id === issue.pageId)
    if (i < 0) return
    setSpread(spreadOf(i))
    setShowSelection({ pageId: book.pages[i].id, elId: issue.elId })
    setTab('edit')
  }

  const steps: { id: Tab; label: string; disabled?: boolean }[] = [
    { id: 'pick', label: 'Pick' },
    { id: 'crew', label: 'Crew' },
    { id: 'edit', label: 'Edit', disabled: !hasPages },
    { id: 'export', label: 'Export', disabled: !hasPages },
  ]

  return (
    <AssetContext.Provider value={assets}>
      <div className="tb-workspace">
        <header className={compact ? 'tb-header tb-header--compact' : 'tb-header'}>
          {size !== 'small' && (
            <div className="tb-header__brand">
              <span className="tb-wordmark">Travel Book</span>
              {!compact && folder?.name && (
                <>
                  {/* The CSS ellipsis and title only help a mouse; the full name is always in the text for everyone else. */}
                  <span className="tb-header__trip" title={folder.name} aria-hidden="true">{folder.name}</span>
                  <span className="tb-sr-only">{folder.name}</span>
                </>
              )}
            </div>
          )}
          <nav aria-label="Book steps">
            {size === 'small' ? <StepMenu<Tab> steps={steps} current={tab} onSelect={setTab} /> : <Stepper<Tab> steps={steps} current={tab} onSelect={setTab} />}
          </nav>
          <div className="tb-header__actions">
            {!compact && status}
            <UndoRedo />
            <SaveControls canWrite={!!folder?.canWrite} compact={compact} />
            {compact
              ? <MoreMenu buttonRef={moreButton} folderName={folder?.name} status={canSaveProject ? saveWords.label : null} versions={!!folderKey} leaving={leaving} start={!!onStart}
                  onChoose={(k) => (k === 'versions' ? setVersionsOpen(true) : k === 'folder' || k === 'start' ? leaveFor(k) : setCreditsOpen(true))} />
              : (
                <>
                  {folderKey && <Button variant="ghost" size="sm" ref={versionsButton} title="Versions" onClick={() => setVersionsOpen(true)}>Versions</Button>}
                  <Button variant="ghost" size="sm" ref={folderButton} title={leaving} onClick={() => leaveFor('folder')}>{leaving}</Button>
                  {onStart && <Button variant="ghost" size="sm" ref={startButton} title="Start screen" onClick={() => leaveFor('start')}>Start screen</Button>}
                  <CreditsButton ref={creditsButton} onClick={() => setCreditsOpen(true)} />
                </>
              )}
          </div>
        </header>
        {/* In the header there is no room for it: how the photos are coming in, and what went wrong. */}
        {compact && <div className="tb-header__line">{status}{projectError && <span role="alert" className="tb-header__error">{projectError}</span>}</div>}
        {lineSince !== null && <BackupLine downloadedAt={downloadedAt} onClose={() => { lineClosed.current = true; setLineSince(null); if (!downloadedAt) closeReminder() }} />}
        {updateLine === 'shown' && update && lineSince === null && <UpdateLine busy={exporting || findingPlaces || projectState === 'saving'} onClose={() => setUpdateLine('closed')} />}
        {notice && (
          <div data-testid="copy-notice" className="tb-notice">
            <p role="status">{notice}</p>
            <IconButton size="sm" label="Close this note" icon={<X />} onClick={onNoticeClose} />
          </div>
        )}
        {someone && (
          <div data-testid="someone-notice" className={`tb-notice tb-notice--someone${someone.came ? ' tb-notice--pick' : ''}`}>
            <p ref={someoneText} tabIndex={-1} role="status">{someone.text}</p>
            {someone.came && <Button size="sm" onClick={pickAgain} disabled={busy}>Pick the best again</Button>}
            <IconButton size="sm" label="Close this note" icon={<X />} onClick={() => setSomeone(null)} />
          </div>
        )}
        {relinkShown && <RelinkSummary key={restored?.n ?? 0} info={relinkShown} />}
        {findingPlaces && <p role="status" className="tb-hint" style={{ margin: '8px 16px' }}>Finding place names…</p>}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {tab === 'pick' && folder?.device && <PartNote tripId={folder.device} photos={scanned.length} folders={book.folders} />}
          {tab === 'pick' && folder?.device && <PlaceNote tripId={folder.device} items={items} done={!busy} />}
          {tab === 'pick' && (
            <PickScreen items={choices} others={others} videos={videos} features={features} perDay={perDay} busy={busy || findingPlaces} hasPages={hasPages}
              noteOld={noteOld} onPerDay={(n) => slide(n)} oldPicks={oldPicks && !begun(book)}
              onBuild={() => (hasPages ? setConfirmRebuild(true) : build())} onTrim={changeTrim} onAddPhotos={onAddPhotos} onAddFiles={onAddFiles} onAddZip={onAddZip}
              onAddSomeone={folder && (folder.device ? onKeep : onCopied) ? (from, atNames) => { someoneFrom.current = from; setSomeone(null); setSomeoneOpen(atNames ? 'names' : 'add') } : undefined} someoneButton={someoneButton} />
          )}
          {tab === 'crew' && <CrewScreen items={items} />}
          {tab === 'edit' && hasPages && <Editor clip={clip} onClip={setClip} diary={diary} assets={assets} items={items} initialSpread={spread} onSpreadChange={setSpread}
            initialPage={size === 'small' ? page : undefined} onPageChange={setPage} initialSelection={showSelection} />}
          {/* Kept mounted once opened, so a running export, and how it ended, survives a look at another tab and undoing the build. */}
          {exportOpened && (
            <div style={{ display: tab === 'export' ? 'contents' : 'none' }}>
              <ExportScreen items={items} folder={folder} folderKey={folderKey} onShow={showIssue} onTrim={changeTrim} active={tab === 'export'} onRunning={setExporting} />
            </div>
          )}
        </div>
        {versionsOpen && (
          <VersionsDialog folder={folder} folderKey={folderKey} items={raw} onClose={() => { setVersionsOpen(false); (versionsButton.current ?? moreButton.current)?.focus() }}
            onRestored={(info) => setRestored((r) => ({ info, n: (r?.n ?? 0) + 1 }))} />
        )}
        {someoneOpen && folder && (
          <AddSomeone folder={folder} scanned={raw} items={items} onCopied={onCopied} onKeep={onKeep} saving={projectState === 'saving'} atNames={someoneOpen === 'names'} returnFocusTo={someoneBack}
            onClose={() => setSomeoneOpen(null)} onDone={(n) => { setSomeone(n); setSomeoneOpen(null) }} />
        )}
        {creditsOpen && <CreditsDialog opener={creditsOpener} onClose={() => setCreditsOpen(false)} />}
        {askStop && (
          <ConfirmDialog title={askStop === 'folder' && !folder?.device ? 'Open another folder?' : 'Leave this book?'} cancelLabel="Stay"
            confirmLabel={askStop === 'folder' && !folder?.device ? leaving : exporting ? 'Leave and stop it' : 'Leave'}
            message={!exporting ? 'The export is no longer running. Your book is kept.'
              : `The files of this book are still being made. ${askStop === 'folder' && !folder?.device ? 'Opening another folder' : 'Leaving'} stops that before they are finished. Your book is kept.`}
            onCancel={() => { setAskStop(null); toWayOut() }} onConfirm={() => { setAskStop(null); toWayOut(); goOut() }} />
        )}
        {askLeave && (
          <ConfirmDialog title="Leave without keeping your changes?" confirmLabel="Leave and lose them" cancelLabel="Stay" onCancel={() => { setAskLeave(null); toWayOut() }} onConfirm={() => { setAskLeave(null); askLeave() }}
            message="The last changes could not be kept in this browser, which may be full. Stay and press Save to download a copy of the book, or free some space on this device." />
        )}
        {confirmRebuild && (
          <ConfirmDialog title="Rebuild the layout?" confirmLabel="Replace my layout" onCancel={() => setConfirmRebuild(false)} onConfirm={build}
            message={`This replaces your page layout: the pages are laid out again from the picked photos, day by day, and your edits on them and your order of them are lost. The crew, title and picks stay. You can undo it from the editor.${noDateWarning}${friendsNotesWarning}`} />
        )}
        {pendingTrim && (
          <ConfirmDialog title="Change the page size?" confirmLabel="Change size and replace my layout" onCancel={() => setPendingTrim(null)} onConfirm={rebuildAtNewSize}
            message={`Changing the page size lays the pages out again at the new size, day by day: your edits on them and your order of them are lost. The crew, title and picks stay. You can undo it from the editor.${noDateWarning}${friendsNotesWarning}`} />
        )}
      </div>
    </AssetContext.Provider>
  )
}
