// Open a trip folder, stream its thumbnails, then the screens: Pick -> Crew <-> Edit (Workspace).
// Reopening a folder that has a saved book (travelbook.json and/or the browser's autosave) offers to continue
// it (the newer copy by default) or start fresh. Photos that were renamed or moved are relinked on open.
import { useRef, useState } from 'react'
import { Check, FileUp, FolderOpen, Images, Printer, ShieldCheck, Users } from 'lucide-react'
import { doneSummary } from '../core/progress'
import { hasFolderWriteAccess, pickFolder, pickFolderReadOnly, type TripFolder } from '../platform/folder'
import { ChangeFolderDialog, OPEN_FOLDER, OPEN_READ_ONLY } from './ChangeFolderDialog'
import { ConfirmDialog } from './ConfirmDialog'
import { ResumePrompt } from './ResumePrompt'
import { CreditsLink } from './CreditsLink'
import { Button, Callout, Card } from './kit'
import { OpeningView } from './OpeningView'
import { ProgressPill } from './ProgressPill'
import { BookProvider } from './useBook'
import { useOpening } from './useOpening'
import { Workspace } from './Workspace'

export function App() {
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
        onStartFresh={() => void trip.startFresh(resume)} />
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
          autoPick={initial.auto} onChangeFolder={changeFolder} status={status} folder={folder} folderKey={key} continued={initial.continued} relink={relinkInfo} />
      </BookProvider>
      {changing && (
        <ChangeFolderDialog error={error} onOpen={(readOnly) => open(readOnly)} returnFocusTo={changeFrom} chooser={chooser}
          onClose={() => { setChanging(false); setError(null); forgetChosen() }} />
      )}
      {ask && (
        <ConfirmDialog title="Replace travelbook.json?" confirmLabel="Replace travelbook.json"
          message={ask.message} onCancel={() => { ask.answer(false); setAsk(null) }} onConfirm={() => { ask.answer(true); setAsk(null) }} />
      )}
      </>
    )
  }

  return (
    <main className="tb-start">
      {opening ? status : (
        <Card className="tb-start__card">
          <h1 className="tb-wordmark tb-start__wordmark">Travel Book</h1>
          <p className="tb-start__tagline">Turn a trip folder into a printable diary book</p>
          <Button variant="primary" size="lg" icon={<FolderOpen />} onClick={() => open()} className="tb-start__open">{OPEN_FOLDER}</Button>
          {hasFolderWriteAccess() && (
            <Button variant="ghost" size="sm" className="tb-start__readonly" onClick={() => open(true)}>{OPEN_READ_ONLY}</Button>
          )}
          {hasFolderWriteAccess() && chooser}
          <ol className="tb-start__steps">
            <li><span className="tb-start__step-icon" aria-hidden="true"><Images /></span>Pick the best photos</li>
            <li><span className="tb-start__step-icon" aria-hidden="true"><Users /></span>Add your crew</li>
            <li><span className="tb-start__step-icon" aria-hidden="true"><Printer /></span>Print the book</li>
          </ol>
          <p className="tb-start__privacy"><ShieldCheck className="tb-icon" aria-hidden="true" /> Your photos never leave this device.</p>
          {!hasFolderWriteAccess() && (
            <Callout tone="info">
              <p>This browser opens folders read-only; the book will be downloaded instead of saved into the folder.</p>
              <p className="tb-start__choose">Continuing a book you downloaded earlier? Choose its travelbook.json before opening the folder.</p>
              {chooser}
            </Callout>
          )}
          {error && <Callout tone="error">{error}</Callout>}
          {folder && status}
        </Card>
      )}
      <footer className="tb-start__footer"><CreditsLink /></footer>
    </main>
  )
}
