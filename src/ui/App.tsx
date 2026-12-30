// Open a trip folder, stream its thumbnails, then the screens: Pick -> Crew <-> Edit (Workspace).
// Reopening a folder that has a saved book (travelbook.json and/or the browser's autosave) offers to continue
// it (the newer copy by default) or start fresh. Photos that were renamed or moved are relinked on open.
import { useEffect, useRef, useState } from 'react'
import { Check, FileUp } from 'lucide-react'
import { isMediaPath } from '../core/media'
import { doneSummary } from '../core/progress'
import { copyPhotos, copySummary, leftWords, spaceFor, stillToCome } from '../platform/copyPhotos'
import { deviceFolder } from '../platform/deviceFolder'
import { PHOTO_ACCEPT, PHOTO_FILES_ACCEPT, canPickFolder, galleryOnly, hasFolderWriteAccess, pickFolder, pickFolderReadOnly, pickPhotos, pickZips, type TripFolder } from '../platform/folder'
import { inOwnWindow } from '../offline/install'
import { offline } from '../offline/page'
import { keepAwake } from '../platform/keepAwake'
import { askToKeepStorage } from '../platform/keepStorage'
import { isFull } from '../platform/idbWrite'
import { NO_PHOTOS, isArchive, readZips, usable, type Incoming, type LeftOut, type Taken, type Zips } from '../platform/incoming'
import { TripGone, createTrip, deleteTrip, getTrip, type DeviceTrip } from '../platform/trips'
import { forgetBack, readBack } from './comeBack'
import { ChangeFolderDialog } from './ChangeFolderDialog'
import { ConfirmDialog } from './ConfirmDialog'
import { ResumePrompt } from './ResumePrompt'
import { sizeText } from './sizeText'
import { CreditsLink } from './CreditsLink'
import { AddingDialog, CopyProgress } from './CopyProgress'
import { NewTripDialog } from './NewTripDialog'
import { OpeningView } from './OpeningView'
import { ProgressPill } from './ProgressPill'
import { StartScreen } from './StartScreen'
import { TripGoneDialog, useTripGone } from './TripGoneDialog'
import { BookProvider } from './useBook'
import { useOpening } from './useOpening'
import { Workspace } from './Workspace'
import { ZipLooking } from './ZipLooking'

/** What was chosen or dropped, with the names of folders among it. */
interface Given { files: File[]; folders: string[] }

/** Folders dropped with files: a page is only given one through its button. */
const folderWords = (folders: readonly string[]): string => (folders.length
  ? `${folders.length === 1 ? `The folder "${folders[0]}" was` : `The folders ${folders.map((f) => `"${f}"`).join(', ')} were`} left out: ${canPickFolder() ? `open ${folders.length === 1 ? 'it' : 'one'} with Open trip folder, or drop the photos in it.` : 'drop the photos in it instead.'}`
  : '')

/** `onAbout`: back to the landing page. */
export function App({ onAbout }: { onAbout?(): void } = {}) {
  useEffect(() => offline.start(), []) // the app is on screen: this version works
  const trip = useOpening()
  const { folder, items, videos, failures, phase, error, setError, resume, resumeError, initial, relinkInfo, key, assets, opening, progress, now, thumbCount, ask, setAsk } = trip
  // Deleted in another tab while it is open here: only its book is left to offer, over whatever else was going on.
  const gone = useTripGone(folder?.device && initial ? key : null)
  // Back from a reload that an export asked for (see comeBack).
  const [back, setBack] = useState(readBack)
  useEffect(() => {
    if (!back) return
    forgetBack()
    if (back.trip) void getTrip(back.trip).then((t) => { if (t) return trip.openTrip(deviceFolder(t)); setError('The trip that was open here was deleted in another tab or window.') }).catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (initial) setBack(null) }, [initial]) // the first book that opens has read it
  // A travelbook.json picked by hand (read-only browsers cannot find one that is not inside the folder).
  const [chosen, setChosen] = useState<{ name: string; text: string } | null>(null)
  // Reading it takes a moment: only the last file chosen counts, and none once it was forgotten.
  const choosing = useRef(0)
  function forgetChosen() { choosing.current++; setChosen(null) }
  async function choose(file: File | undefined) {
    const turn = ++choosing.current
    const next = file ? { name: file.name, text: await file.text() } : null
    if (choosing.current === turn) setChosen(next)
  }
  // The Change folder question, open over the workspace; `changeFrom` gets the focus back.
  const [changing, setChanging] = useState(false)
  const changeFrom = useRef<HTMLElement | null>(null)

  // Photos chosen for a new trip, until it has a name; then their copying.
  const [naming, setNaming] = useState<{ files: File[] | Zips; asFiles: boolean; given: Given; /** Files left out before, when they are not from a zip. */ left?: LeftOut } | null>(null)
  /** The name typed so far, should more files be dropped on the dialog. */
  const typedName = useRef<string | null>(null)
  const stopNaming = () => { typedName.current = null; setNaming(null) }
  /** What `error` says when it is only a hint. */
  const [mild, setMild] = useState<string | null>(null)
  const [copying, setCopying] = useState<{ name: string; done: number; total: number; stop: AbortController } | null>(null)
  /** Copying was called off: the start screen puts the focus where it began. */
  const calledOff = useRef(false)
  /** What came of copying, where there is more to say than that all went well. */
  const [notice, setNotice] = useState<string | null>(null)

  /** `asFiles`: from the file chooser, for what the gallery leaves out. */
  async function choosePhotos(asFiles = false) {
    setError(null)
    try { await take(await pickPhotos(asFiles ? PHOTO_FILES_ACCEPT : PHOTO_ACCEPT), asFiles) } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(String(e))
    }
  }

  /** Chosen or dropped files: photos as they are, or, with a zip or Google's own files among them, what belongs together. */
  async function take(files: File[], asFiles = false, folders: string[] = []) {
    const given = { files, folders }
    if (!files.some((f) => isArchive(f) || /\.json$/i.test(f.name))) {
      const { photos, left } = usable(files)
      if (photos.length) setNaming({ files: photos, asFiles, given, left })
      else { stopNaming(); setError([NO_PHOTOS, leftWords(left), folderWords(folders)].filter(Boolean).join(' ')) }
      return
    }
    const zips = await lookInto(files)
    if (zips?.folders.length) setNaming({ files: zips, asFiles: true, given })
    else if (zips) {
      const said = [zips.none, folderWords(folders)].filter(Boolean).join(' ')
      stopNaming(); setError(said); setMild(zips.onlyFacts ? said : null)
    }
  }

  // While a zip's list is read; closing that drops what comes of it.
  const looking = useRef<AbortController | null>(null)
  const [isLooking, setIsLooking] = useState(false)
  function stopLooking() { looking.current?.abort(); looking.current = null; setIsLooking(false) }
  /** What is in the zips, or null when that was called off. */
  async function lookInto(files: File[], trip?: DeviceTrip | null): Promise<Zips | null> {
    looking.current?.abort()
    const stop = looking.current = new AbortController()
    setIsLooking(true)
    try {
      const zips = await readZips(files, { trip, signal: stop.signal })
      return stop.signal.aborted ? null : zips
    } catch (e) {
      if (stop.signal.aborted) return null
      throw e
    } finally {
      if (looking.current === stop) { looking.current = null; setIsLooking(false) }
    }
  }

  /** Zips for a new trip, or for the one that is open. */
  async function chooseZip() {
    setError(null)
    try { await take(await pickZips()) } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(String(e))
    }
  }

  function dropped(files: File[], folders: string[]) {
    if (isLooking) return
    // On the dialog that asks for a name, they go with those chosen before.
    if (naming) {
      const { given } = naming, isThere = (f: File) => given.files.some((g) => g.name === f.name && g.size === f.size && g.lastModified === f.lastModified)
      void take([...given.files, ...files.filter((f) => !isThere(f))], naming.asFiles, [...new Set([...given.folders, ...folders])])
      return
    }
    setError(null)
    if (files.some((f) => isArchive(f) || isMediaPath(f.name) || f.type.startsWith('image/'))) void take(files, false, folders)
    else if (files.length) setError(['Drop photos here, or a zip with photos in it.', folderWords(folders)].filter(Boolean).join(' '))
    else if (folders.length) setError(canPickFolder() ? 'To open a folder, press Open trip folder and choose it there.' : 'This browser cannot open folders. Choose the photos or the zip instead.')
  }

  async function makeTrip(name: string, files: readonly (File | Incoming)[], taken?: Taken, left = taken?.left, problems: readonly string[] = []) {
    void askToKeepStorage() // in the press
    calledOff.current = false
    stopNaming()
    const stop = new AbortController(), sleep = keepAwake()
    let made: DeviceTrip | null = null
    try {
      made = await createTrip(name)
      const { id, name: kept } = made
      setCopying({ name: kept, done: 0, total: files.length, stop })
      const result = await copyPhotos(made, files, { left, taken, signal: stop.signal, onProgress: (done, total) => setCopying({ name: kept, done, total, stop }) })
      if (result.cancelled || !result.added.length) {
        calledOff.current = true
        await deleteTrip(id)
        if (!result.cancelled) setError(copySummary(result))
        return
      }
      const more = result.same || result.videos || result.notPhotos || result.failed.length || result.full.length || (left && Object.values(left).some((n) => typeof n === 'number' && n > 0))
      setNotice(more || problems.length ? [copySummary(result), ...problems].join(' ') : null)
      await trip.openTrip(deviceFolder(made))
    } catch (e) {
      // Without even a record there is nowhere to keep them.
      setError(e instanceof TripGone ? e.message
        : isFull(e) ? 'There is no room left in this browser for another trip. Delete one, or free some space on this device.'
        : made ? `The photos could not be copied: ${e instanceof Error ? e.message || e.name : String(e)}`
        : `This browser can't keep photos here, as in a private window.${canPickFolder() ? " Open the trip's folder instead." : ''}`)
    } finally {
      sleep()
      setCopying(null)
    }
  }

  /** More photos for the open trip. */
  const [adding, setAdding] = useState<{ done: number; total: number; stop: AbortController } | null>(null)
  const addFrom = useRef<HTMLElement | null>(null)
  const noteAddFrom = () => { addFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null }
  async function addPhotos(asFiles = false) {
    noteAddFrom()
    let files: File[]
    try { files = await pickPhotos(asFiles ? PHOTO_FILES_ACCEPT : PHOTO_ACCEPT) } catch { return }
    await copyIn(files)
  }
  const [zipToAdd, setZipToAdd] = useState<{ zips: Zips; here: DeviceTrip['photos'] } | null>(null)
  async function addZip() {
    noteAddFrom()
    let files: File[]
    try { files = await pickZips() } catch { return }
    const kept = folder?.device ? await getTrip(folder.device).catch(() => null) : null
    const zips = await lookInto(files, kept)
    if (!zips) return
    if (zips.folders.length) { setZipToAdd({ zips, here: kept?.photos ?? [] }); return }
    // A part with no photos of its own may say when and where those here were taken, or bring nothing.
    const taken = zips.take([])
    if (!taken.tells.length) setNotice(zips.onlyFacts ? 'There are no photos in it, only the small files that say when and where photos were taken, and they say nothing new of those here.' : zips.none)
    else await copyIn([], taken, zips.problems)
  }
  async function copyIn(files: readonly (File | Incoming)[], taken?: Taken, problems: readonly string[] = []) {
    const kept = folder?.device ? await getTrip(folder.device).catch(() => null) : null
    const stop = new AbortController(), coming = stillToCome(files, kept?.photos ?? []), room = await spaceFor(coming.reduce((n, f) => n + f.size, 0), coming.length)
    if (!room.could) { setNotice(`These photos need ${sizeText(room.needed)}, and this browser has room for ${sizeText(room.free ?? 0)}. None were added.`); return }
    setAdding({ done: 0, total: files.length, stop })
    const sleep = keepAwake()
    try {
      const result = await trip.addPhotos(files, { left: taken?.left, taken, signal: stop.signal, onProgress: (done, total) => setAdding({ done, total, stop }) })
      if (result) setNotice([copySummary(result), ...problems].join(' '))
    } catch (e) {
      if (!(e instanceof TripGone)) setNotice(`The photos could not be added: ${e instanceof Error ? e.message || e.name : String(e)}`)
    } finally {
      sleep()
      setAdding(null)
    }
  }

  async function open(readOnly = false) {
    setError(null)
    let f: TripFolder
    try { f = await (readOnly ? pickFolderReadOnly() : pickFolder()) } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(String(e))
      return
    }
    setChanging(false)
    const pickedFile = chosen?.text
    forgetChosen()
    await trip.openTrip(f, { pickedFile })
  }

  /** From an open trip back to the start screen, with the list of those on this device. */
  function leave() { calledOff.current = false; setNotice(null); trip.close() }

  /** Change folder asks how to open the new one where there is a choice; the open book stays until a folder is picked. */
  function changeFolder() {
    if (!hasFolderWriteAccess()) { void open(); return }
    changeFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setError(null)
    forgetChosen()
    setChanging(true)
  }

  const failureList = failures.length > 0 && (
    <ul className="tb-failures__list">
      {failures.map((f) => <li key={f.id} data-testid="thumb-error" data-kind={f.kind}>{f.id}: {f.error}</li>)}
    </ul>
  )
  // The one status element: the opening view, then the compact pill while thumbnails are made, then
  // a check icon and the failures (if any). Its text is screen-reader only: "N files read" when done, "N / M thumbnails"
  // while loading (a progress view shows the same numbers).
  const status = folder && (
    <div data-testid="status" data-phase={phase} className="tb-status">
      {phase === 'done'
        ? (
          // Quiet when all is well: just a check; the words are for screen readers.
          <span className="tb-status__summary">
            {!error && !failures.length && <Check className="tb-icon" aria-hidden="true" />}
            <span className="tb-sr-only">{doneSummary(items.length, failures.length)}</span>
          </span>
        )
        : (
          <span className="tb-sr-only">
            {folder.name}: {thumbCount} / {items.length} thumbnails{failures.length ? `, ${failures.length} failed` : ''}
            {phase === 'scanning' ? ' (reading photo info…)' : ''}
          </span>
        )}
      {opening && progress
        ? <OpeningView folderName={folder.name} progress={progress} now={Math.max(now, progress.phaseStartedAt)} failures={failureList} />
        : <>
          {phase === 'thumbnails' && progress && <ProgressPill progress={progress} />}
          {failureList && (
            <details className="tb-failures">
              <summary>{failures.length} {failures.length === 1 ? 'file' : 'files'} could not be read</summary>
              {failureList}
            </details>
          )}
        </>}
    </div>
  )

  if (resume && folder && key) {
    const { choice } = resume
    return (
      <ResumePrompt tripName={folder.name} status={status} source={choice?.primary.source} savedAt={choice?.primary.savedAt} problem={resume.problem}
        onContinue={choice ? () => trip.begin(choice.primary, resume) : undefined}
        alternate={choice?.alternate ? { source: choice.alternate.source, savedAt: choice.alternate.savedAt, onChoose: () => trip.begin(choice.alternate!, resume) } : null}
        error={resumeError}
        onStartFresh={() => void trip.startFresh(resume)} onBack={inOwnWindow() ? leave : undefined} />
    )
  }

  const chooser = (
      <div className="tb-row tb-start__callout-row">
        <label className="tb-btn tb-btn--secondary tb-btn--sm tb-filebtn">
          <FileUp className="tb-icon" aria-hidden="true" />
          {chosen ? 'Choose another file' : 'Choose travelbook.json'}
          <input type="file" accept=".json,application/json" data-testid="project-input" className="tb-filebtn__input"
            onChange={(e) => void choose(e.target.files?.[0])} />
        </label>
        {chosen && <span className="tb-filebtn__name">Using {chosen.name}.</span>}
      </div>
  )

  if (initial && key && assets) {
    return (
      <>
      <BookProvider key={key} initial={initial.book} folderKey={key} persist={trip.persist} savedProject={initial.savedProject} backup={initial.backup} byHand={initial.byHand}>
        <Workspace assets={assets} items={items} videos={videos} features={trip.features} phase={phase === 'idle' ? 'scanning' : phase}
          autoPick={initial.auto} onChangeFolder={folder?.device ? leave : changeFolder} onStart={!folder?.device && inOwnWindow() ? leave : undefined} notice={notice} onNoticeClose={() => setNotice(null)} onAddPhotos={folder?.device ? () => void addPhotos() : undefined} onAddFiles={folder?.device && galleryOnly() ? () => void addPhotos(true) : undefined} onAddZip={folder?.device ? () => void addZip() : undefined} onCopied={folder?.device ? undefined : trip.addFolder} onKeep={folder?.device ? trip.addPhotos : undefined} status={status} folder={folder} folderKey={key} continued={initial.continued} startAt={back?.key === key && !initial.auto ? 'export' : undefined} relink={relinkInfo} />
        {gone && <TripGoneDialog name={folder?.name ?? ''} onLeave={leave} />}
      </BookProvider>
      {changing && (
        <ChangeFolderDialog error={error} onOpen={(readOnly) => open(readOnly)} returnFocusTo={changeFrom} chooser={chooser}
          onClose={() => { setChanging(false); setError(null); forgetChosen() }} />
      )}
      {isLooking && !gone && <ZipLooking onCancel={stopLooking} />}
      {zipToAdd && !gone && <NewTripDialog adding files={zipToAdd.zips} here={zipToAdd.here} onCancel={() => setZipToAdd(null)} onMake={(_name, photos, taken) => { setZipToAdd(null); void copyIn(photos, taken) }} />}
      {adding && !gone && <AddingDialog done={adding.done} total={adding.total} onStop={() => adding.stop.abort()} returnFocusTo={addFrom} />}
      {ask && (
        <ConfirmDialog title="Replace travelbook.json?" confirmLabel="Replace travelbook.json"
          message={ask.message} onCancel={() => { ask.answer(false); setAsk(null) }} onConfirm={() => { ask.answer(true); setAsk(null) }} />
      )}
      </>
    )
  }

  if (opening) return <main className="tb-start">{status}<footer className="tb-start__footer"><CreditsLink /></footer></main>
  if (copying) {
    return <main className="tb-start"><CopyProgress name={copying.name} done={copying.done} total={copying.total} onCancel={() => copying.stop.abort()} /></main>
  }
  return (
    <>
      <StartScreen onAbout={chosen ? undefined : onAbout /* it would forget the file */} focusPhotos={calledOff.current} error={error} mild={error === mild} onOpen={(readOnly) => void open(readOnly)} onChoosePhotos={() => void choosePhotos()} onChooseZip={() => void chooseZip()} onDrop={dropped} dropInDialog={!!naming} chooser={chooser} status={folder && status}
        onContinue={(t) => { void askToKeepStorage(); void trip.openTrip(deviceFolder(t)) }} />
      {isLooking && <ZipLooking onCancel={stopLooking} />}
      {naming && (
        <NewTripDialog key={`${naming.given.files.length}/${naming.given.folders.length}`} files={naming.files} notes={[naming.left && leftWords(naming.left), folderWords(naming.given.folders)].filter((n): n is string => !!n)} onCancel={stopNaming}
          named={typedName.current} onName={(name) => { typedName.current = name }}
          onMake={(name, photos, taken) => void makeTrip(name, photos, taken, taken?.left ?? naming.left, [...(Array.isArray(naming.files) ? [] : naming.files.problems), folderWords(naming.given.folders)].filter(Boolean))}
          onChooseFiles={galleryOnly() && !naming.asFiles ? () => void choosePhotos(true) : undefined} />
      )}
    </>
  )
}
