// Open a trip folder, stream its thumbnails, then the screens: Pick -> Crew <-> Edit (Workspace).
// Reopening a folder that has a saved book (travelbook.json and/or the browser's autosave) offers to continue
// it (the newer copy by default) or start fresh. Photos that were renamed or moved are relinked on open.
import { useEffect, useRef, useState } from 'react'
import { Check, FileUp } from 'lucide-react'
import { doneSummary } from '../core/progress'
import { copyPhotos, copySummary, spaceFor } from '../platform/copyPhotos'
import { deviceFolder } from '../platform/deviceFolder'
import { PHOTO_ACCEPT, PHOTO_FILES_ACCEPT, canPickFolder, hasFolderWriteAccess, pickFolder, pickFolderReadOnly, pickPhotos, type TripFolder } from '../platform/folder'
import { inOwnWindow } from '../offline/install'
import { offline } from '../offline/page'
import { keepAwake } from '../platform/keepAwake'
import { askToKeepStorage } from '../platform/keepStorage'
import { isFull } from '../platform/idbWrite'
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
  const [naming, setNaming] = useState<{ files: File[]; asFiles: boolean } | null>(null)
  const [copying, setCopying] = useState<{ name: string; done: number; total: number; stop: AbortController } | null>(null)
  /** What came of copying, where there is more to say than that all went well. */
  const [notice, setNotice] = useState<string | null>(null)

  /** `asFiles`: from the file chooser, for what the gallery leaves out. */
  async function choosePhotos(asFiles = false) {
    setError(null)
    try { setNaming({ files: await pickPhotos(asFiles ? PHOTO_FILES_ACCEPT : PHOTO_ACCEPT), asFiles }) } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(String(e))
    }
  }

  async function makeTrip(name: string, files: File[]) {
    void askToKeepStorage() // in the press
    setNaming(null)
    const stop = new AbortController(), sleep = keepAwake()
    let made: DeviceTrip | null = null
    try {
      made = await createTrip(name)
      const { id, name: kept } = made
      setCopying({ name: kept, done: 0, total: files.length, stop })
      const result = await copyPhotos(made, files, { signal: stop.signal, onProgress: (done, total) => setCopying({ name: kept, done, total, stop }) })
      if (result.cancelled || !result.added.length) {
        await deleteTrip(id)
        if (!result.cancelled) setError(copySummary(result))
        return
      }
      setNotice(result.same || result.videos || result.notPhotos || result.failed.length || result.full.length ? copySummary(result) : null)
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
    const stop = new AbortController(), bytes = files.reduce((n, f) => n + f.size, 0), room = await spaceFor(bytes, files.length)
    if (!room.fits) { setNotice(`These photos need ${sizeText(room.needed)}, and this browser has room for ${sizeText(room.free ?? 0)}. None were added.`); return }
    setAdding({ done: 0, total: files.length, stop })
    const sleep = keepAwake()
    try {
      const result = await trip.addPhotos(files, { signal: stop.signal, onProgress: (done, total) => setAdding({ done, total, stop }) })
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
          autoPick={initial.auto} onChangeFolder={folder?.device ? leave : changeFolder} onStart={!folder?.device && inOwnWindow() ? leave : undefined} notice={notice} onNoticeClose={() => setNotice(null)} onAddPhotos={folder?.device ? () => void addPhotos() : undefined} status={status} folder={folder} folderKey={key} continued={initial.continued} relink={relinkInfo} />
      </BookProvider>
      {changing && (
        <ChangeFolderDialog error={error} onOpen={(readOnly) => open(readOnly)} returnFocusTo={changeFrom} chooser={chooser}
          onClose={() => { setChanging(false); setError(null); forgetChosen() }} />
      )}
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
      <StartScreen error={error} onOpen={(readOnly) => void open(readOnly)} onChoosePhotos={() => void choosePhotos()} chooser={chooser} status={folder && status}
        onContinue={(t) => { void askToKeepStorage(); void trip.openTrip(deviceFolder(t)) }} />
      {naming && (
        <NewTripDialog files={naming.files} onCancel={() => setNaming(null)} onMake={(name) => void makeTrip(name, naming.files)}
          onChooseFiles={/Android/.test(navigator.userAgent) && !naming.asFiles ? () => void choosePhotos(true) : undefined} />
      )}
    </>
  )
}
