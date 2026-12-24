// Open a trip folder, stream its thumbnails, then the screens: Pick -> Crew <-> Edit (Workspace).
// Reopening a folder that has a saved book (travelbook.json and/or the browser's autosave) offers to continue
// it (the newer copy by default) or start fresh. Photos that were renamed or moved are relinked on open.
import { useEffect, useRef, useState } from 'react'
import { Check, FileUp } from 'lucide-react'
import { isMediaPath } from '../core/media'
import { doneSummary } from '../core/progress'
import { copyPhotos, copySummary, spaceFor } from '../platform/copyPhotos'
import { deviceFolder } from '../platform/deviceFolder'
import { PHOTO_ACCEPT, PHOTO_FILES_ACCEPT, canPickFolder, hasFolderWriteAccess, pickFolder, pickFolderReadOnly, pickPhotos, pickZips, type TripFolder } from '../platform/folder'
import { inOwnWindow } from '../offline/install'
import { offline } from '../offline/page'
import { keepAwake } from '../platform/keepAwake'
import { askToKeepStorage } from '../platform/keepStorage'
import { isFull } from '../platform/idbWrite'
import { isArchive, readZips, type Incoming, type LeftOut, type Zips } from '../platform/incoming'
import { TripGone, createTrip, deleteTrip, type DeviceTrip } from '../platform/trips'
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
import { BookProvider } from './useBook'
import { useOpening } from './useOpening'
import { Workspace } from './Workspace'
import { ZipLooking } from './ZipLooking'

export function App() {
  useEffect(() => offline.start(), []) // the app is on screen: this version works
  const trip = useOpening()
  const { folder, items, videos, failures, phase, error, setError, resume, resumeError, initial, relinkInfo, key, assets, opening, progress, now, thumbCount, ask, setAsk } = trip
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
  const [naming, setNaming] = useState<{ files: File[] | Zips; asFiles: boolean } | null>(null)
  const [copying, setCopying] = useState<{ name: string; done: number; total: number; stop: AbortController } | null>(null)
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
  async function take(files: File[], asFiles = false) {
    if (!files.some((f) => isArchive(f) || /\.json$/i.test(f.name))) { setNaming({ files, asFiles }); return }
    const zips = await lookInto(files)
    if (zips === null) return
    if (typeof zips === 'string') setError(zips)
    else setNaming({ files: zips, asFiles: true })
  }

  // While a zip's list is read; closing that drops what comes of it.
  const looking = useRef(0)
  const [isLooking, setIsLooking] = useState(false)
  function stopLooking() { looking.current++; setIsLooking(false) }
  /** What is in the zips, why nothing can be had from them, or null when that was called off. */
  async function lookInto(files: File[]): Promise<Zips | string | null> {
    const turn = ++looking.current
    setIsLooking(true)
    const zips = await readZips(files)
    if (looking.current !== turn) return null
    setIsLooking(false)
    return zips.folders.length ? zips : [...zips.problems, ...(zips.problems.length ? [] : ['There are no photos in it that the app can use (JPG, PNG, HEIC or DNG).'])].join(' ')
  }

  /** Zips for a new trip, or for the one that is open. */
  async function chooseZip() {
    setError(null)
    try { await take(await pickZips()) } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(String(e))
    }
  }

  function dropped(files: File[], hadFolder: boolean) {
    if (naming || isLooking) return
    setError(null)
    if (files.some((f) => isArchive(f) || isMediaPath(f.name) || f.type.startsWith('image/'))) void take(files)
    else if (files.length) setError('Drop photos here, or a zip with photos in it.')
    else if (hadFolder) setError(canPickFolder() ? 'To open a folder, press Open trip folder and choose it there.' : 'This browser cannot open folders. Choose the photos or the zip instead.')
  }

  async function makeTrip(name: string, files: readonly (File | Incoming)[], left?: LeftOut, problems: readonly string[] = []) {
    void askToKeepStorage() // in the press
    setNaming(null)
    const stop = new AbortController(), sleep = keepAwake()
    let made: DeviceTrip | null = null
    try {
      made = await createTrip(name)
      const { id, name: kept } = made
      setCopying({ name: kept, done: 0, total: files.length, stop })
      const result = await copyPhotos(made, files, { left, signal: stop.signal, onProgress: (done, total) => setCopying({ name: kept, done, total, stop }) })
      if (result.cancelled || !result.added.length) {
        await deleteTrip(id)
        if (!result.cancelled) setError(copySummary(result))
        return
      }
      const more = result.same || result.videos || result.notPhotos || result.failed.length || result.full.length || (left && Object.values(left).some(Boolean))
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
  async function addPhotos() {
    let files: File[]
    try { files = await pickPhotos() } catch { return }
    await copyIn(files)
  }
  const [zipToAdd, setZipToAdd] = useState<Zips | null>(null)
  async function addZip() {
    let files: File[]
    try { files = await pickZips() } catch { return }
    const zips = await lookInto(files)
    if (typeof zips === 'string') setNotice(zips)
    else setZipToAdd(zips)
  }
  async function copyIn(files: readonly (File | Incoming)[], left?: LeftOut) {
    const stop = new AbortController(), bytes = files.reduce((n, f) => n + f.size, 0), room = await spaceFor(bytes, files.length)
    if (!room.fits) { setNotice(`These photos need ${sizeText(room.needed)}, and this browser has room for ${sizeText(room.free ?? 0)}. None were added.`); return }
    setAdding({ done: 0, total: files.length, stop })
    const sleep = keepAwake()
    try {
      const result = await trip.addPhotos(files, { left, signal: stop.signal, onProgress: (done, total) => setAdding({ done, total, stop }) })
      if (result) setNotice(copySummary(result))
    } catch (e) {
      setNotice(`The photos could not be added: ${e instanceof Error ? e.message || e.name : String(e)}`)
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
  function leave() { setNotice(null); trip.close() }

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
      <BookProvider key={key} initial={initial.book} folderKey={key} persist={trip.persist} savedProject={initial.savedProject} backup={initial.backup}>
        <Workspace assets={assets} items={items} videos={videos} features={trip.features} phase={phase === 'idle' ? 'scanning' : phase}
          autoPick={initial.auto} onChangeFolder={folder?.device ? leave : changeFolder} onStart={!folder?.device && inOwnWindow() ? leave : undefined} notice={notice ?? trip.said} onNoticeClose={() => (notice === null ? trip.setSaid(null) : setNotice(null))} onAddPhotos={folder?.device ? () => void addPhotos() : undefined} onAddZip={folder?.device ? () => void addZip() : undefined} status={status} folder={folder} folderKey={key} continued={initial.continued} relink={relinkInfo} />
      </BookProvider>
      {changing && (
        <ChangeFolderDialog error={error} onOpen={(readOnly) => open(readOnly)} returnFocusTo={changeFrom} chooser={chooser}
          onClose={() => { setChanging(false); setError(null); forgetChosen() }} />
      )}
      {isLooking && <ZipLooking onCancel={stopLooking} />}
      {zipToAdd && <NewTripDialog adding files={zipToAdd} onCancel={() => setZipToAdd(null)} onMake={(_name, photos, left) => { setZipToAdd(null); void copyIn(photos, left) }} />}
      {adding && <AddingDialog done={adding.done} total={adding.total} onStop={() => adding.stop.abort()} />}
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
      <StartScreen error={error} onOpen={(readOnly) => void open(readOnly)} onChoosePhotos={() => void choosePhotos()} onChooseZip={() => void chooseZip()} onDrop={dropped} chooser={chooser} status={folder && status}
        onContinue={(t) => { void askToKeepStorage(); void trip.openTrip(deviceFolder(t)) }} />
      {isLooking && <ZipLooking onCancel={stopLooking} />}
      {naming && (
        <NewTripDialog files={naming.files} onCancel={() => setNaming(null)}
          onMake={(name, photos, left) => void makeTrip(name, photos, left, Array.isArray(naming.files) ? [] : naming.files.problems)}
          onChooseFiles={/Android/.test(navigator.userAgent) && !naming.asFiles ? () => void choosePhotos(true) : undefined} />
      )}
    </>
  )
}
