// "Booklet to print at home" on the Export screen: paper, how the backs get printed, what comes out, the steps to a
// folded and stapled book, and a test sheet to try them with.
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileCheck, Printer } from 'lucide-react'
import type { MediaItem } from '../core/media'
import { HOME_PAPERS, HOME_TURNS, type Book, type ExportSettings } from '../core/model'
import { setHomePrint } from '../core/ops'
import { MOST_SHEETS, PAPERS, bookletPages, homePrintOf, isBlank, maxBooklets, placePage, type BookletSettings, type HomePaper } from '../core/pdf/booklet'
import { REVERSE_NAME, TURN_NAMES } from '../core/pdf/bookletTest'
import type { ExportProgress, ExportResult } from '../core/pdf/plan'
import { volumeLabel } from '../core/pdf/volumes'
import type { TripFolder } from '../platform/folder'
import { LimitedNumber, ResultSummary, failure, plural, withDeps, type Failure } from './exportParts'
import { Button, Callout, Card, ProgressBar } from './kit'
import { mainlyTouch } from './touch'
import { useBook } from './useBook'

export type BookletKind = 'booklet' | 'test'
export type RunBooklet = (kind: BookletKind, book: Book, s: BookletSettings, onProgress: (p: ExportProgress) => void, signal: AbortSignal) => Promise<ExportResult>

interface Props {
  items: MediaItem[]
  folder: TripFolder | null
  folderKey: string
  /** Injected in tests; by default loads the PDF code and runs it in the page. */
  run?: RunBooklet
  /** Quality and copies, as chosen higher up on the screen. */
  copies: Pick<ExportSettings, 'quality' | 'perPerson' | 'includePlainCopy'>
  /** Another export is running. */
  blocked: boolean
  onRunning(running: boolean): void
}

const browserRun = (items: MediaItem[], folder: TripFolder | null, folderKey: string): RunBooklet => async (kind, book, s, onProgress, signal) => {
  const { exportBooklets, exportBookletTest } = await import('../core/pdf/bookletPdf')
  return withDeps({ book, items, folder, folderKey }, signal, (deps, stop) => (kind === 'test' ? exportBookletTest : exportBooklets)(book, s, deps, folder, onProgress, { signal: stop }))
}

type Status =
  | { state: 'idle' | 'cancelled' }
  | { state: 'running'; kind: BookletKind; progress: ExportProgress | null }
  | { state: 'done'; kind: BookletKind; result: ExportResult; hand: boolean }
  | ({ state: 'error' } & Failure)

const TURN_HINTS = {
  short: 'The usual way for booklets.', long: 'For printers that only flip on the long edge: the backs are turned round for you.',
  hand: 'You turn the stack over and print the backs yourself.',
} as const
const inches = (mm: number) => (mm / 25.4).toFixed(1)

/** "142 × 142 mm", and in inches too on paper thought of in inches. */
export function printedSize(trim: { w: number; h: number }, paper: HomePaper): string {
  const { w, h } = placePage(trim, paper)
  return `${Math.round(w)} × ${Math.round(h)} mm${PAPERS[paper].inch ? ` (${inches(w)} × ${inches(h)} in)` : ''}`
}

function steps(s: Pick<BookletSettings, 'paper' | 'turn'>, several: boolean): string[] {
  const print = several ? 'One booklet at a time: print' : 'Print'
  return [
    ...(s.turn === 'hand' ? [
      `${print} the file “1 fronts” on ${s.paper} at actual size (100%), on one side.`,
      'Turn the whole stack over, put it back in the printer, and print “2 backs”.',
    ] : [`${print} it on ${s.paper} at actual size (100%), on both sides, with “Flip on ${s.turn} edge”.`]),
    'Keep the sheets in order and fold them all together down the middle, the front cover outside.',
    'Staple twice on the fold. A long-arm stapler reaches it; needle and thread work too.',
  ]
}

export function BookletCard({ items, folder, folderKey, run, copies, blocked, onRunning }: Props) {
  const { book, apply, saveProject, canSaveProject } = useBook()
  const [split, setSplit] = useState(false)
  const [typed, setTyped] = useState<number | null>(null)
  const [status, setStatus] = useState<Status>({ state: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const home = homePrintOf(book, Intl.DateTimeFormat().resolvedOptions().timeZone)
  const whole = useMemo(() => bookletPages(book, null)[0] ?? [], [book])
  const max = useMemo(() => maxBooklets(book), [book])
  const thick = whole.length / 4 > MOST_SHEETS
  const count = Math.min(max, Math.max(2, typed ?? Math.ceil(whole.length / 4 / MOST_SHEETS)))
  const splitting = thick && split && max > 1
  const booklets = useMemo(() => (splitting ? bookletPages(book, null, count) : [whole]), [book, splitting, count, whole])
  const settings: BookletSettings = { ...copies, ...home, booklets: splitting ? count : 1 }

  const running = status.state === 'running'
  useEffect(() => onRunning(running), [running]) // eslint-disable-line react-hooks/exhaustive-deps
  const off = running || blocked

  const pages = booklets.flat(), blanks = pages.filter(isBlank).length
  const people = (copies.perPerson ? book.crew.length : 0) + (copies.includePlainCopy || !copies.perPerson ? 1 : 0)

  async function start(kind: BookletKind) {
    const ac = new AbortController()
    abort.current = ac
    setStatus({ state: 'running', kind, progress: null })
    try {
      const result = await (run ?? browserRun(items, folder, folderKey))(kind, book, settings, (p) => { if (!ac.signal.aborted) setStatus({ state: 'running', kind, progress: p }) }, ac.signal)
      setStatus({ state: 'done', kind, result, hand: settings.turn === 'hand' })
      // As on every export of the book: the folder's copy of it goes with the PDFs.
      if (kind === 'booklet' && result.target === 'folder' && canSaveProject) void saveProject()
    } catch (e) {
      const f = await failure(e, ac)
      setStatus(f ? { state: 'error', ...f } : { state: 'cancelled' })
    } finally {
      if (abort.current === ac) abort.current = null
    }
  }

  const progress = status.state === 'running' ? status.progress : null
  return (
    <Card title="Booklet to print at home" className="tb-booklet">
      <p className="tb-export__note">Two pages on each side of a sheet, in the right order to fold and staple.</p>
      <p className="tb-hint tb-booklet__hint">Quality and copies are the ones chosen above.</p>
      <fieldset disabled={off} className="tb-export__fieldset">
        <legend className="tb-export__legend">Booklet to print at home</legend>
        <div role="radiogroup" aria-label="Paper" className="tb-export__choices tb-export__choices--row">
          {HOME_PAPERS.map((p) => (
            <label key={p} className="tb-export__choice"><input type="radio" name="home-paper" checked={home.paper === p} onChange={() => apply(setHomePrint({ paper: p }))} /> {p}</label>
          ))}
        </div>
        <div role="radiogroup" aria-label="How your printer prints the backs" className="tb-export__choices">
          <p className="tb-export__note" aria-hidden="true">How your printer prints the backs</p>
          {HOME_TURNS.map((t) => (
            <label key={t} className="tb-export__choice">
              <input type="radio" name="home-turn" checked={home.turn === t} onChange={() => apply(setHomePrint({ turn: t }))} />
              <span>{TURN_NAMES[t]} <span className="tb-hint">{TURN_HINTS[t]}</span></span>
            </label>
          ))}
          {home.turn === 'hand' && (
            <label className="tb-export__choice tb-booklet__under">
              <input type="checkbox" checked={home.backsReversed} onChange={(e) => apply(setHomePrint({ backsReversed: e.target.checked || undefined }))} />
              <span>{REVERSE_NAME} <span className="tb-hint">Only when the test sheets say so.</span></span>
            </label>
          )}
        </div>
      </fieldset>

      <p data-testid="booklet-plan" className="tb-booklet__plan">
        <strong>{plural(pages.length / 4, 'sheet')} of {home.paper}{splitting ? ` in ${count} booklets` : ''}</strong>: {plural(pages.length, 'page')}{blanks > 0 ? `, ${blanks} of them blank` : ''}.
        {' '}Each page is {printedSize(book.trim, home.paper)}.{people > 1 ? ` Makes ${people} copies like this.` : ''}
      </p>
      {thick && (
        <Callout tone="warning">
          <p className="tb-export__flat">{splitting ? 'Staplers take 15 to 25 sheets, fewer of thick paper.' : `${whole.length / 4} sheets are a lot for one fold: staplers take 15 to 25, fewer of thick paper.`}</p>
          {max > 1 && (
            <div className="tb-export__choice tb-booklet__split">
              <input id="split-booklets" type="checkbox" checked={split} disabled={off} onChange={(e) => setSplit(e.target.checked)} />
              <label htmlFor="split-booklets">Split into</label>
              <LimitedNumber ariaLabel="Number of booklets" bare value={count} min={2} max={max} disabled={!split || off} onValue={(n) => setTyped(Math.round(n))} />
              <span>booklets, each with a cover</span>
            </div>
          )}
          {splitting && (
            <ul className="tb-export__files">
              {booklets.map((v, i) => <li key={i}>{volumeLabel(i + 1, v)} — {plural(v.length / 4, 'sheet')}</li>)}
            </ul>
          )}
        </Callout>
      )}
      <ol className="tb-booklet__steps">{steps(home, splitting || people > 1).map((s) => <li key={s}>{s}</li>)}</ol>
      <p className="tb-hint tb-booklet__hint">Try {home.turn === 'hand' ? 'two sheets' : 'one sheet'} first: the test shows whether the backs come out right, and what to choose if they don&apos;t.</p>

      <div className="tb-row">
        <Button variant="secondary" icon={<FileCheck />} onClick={() => void start('test')} disabled={off || book.pages.length === 0}>Make test sheet</Button>
        <Button variant="secondary" icon={<Printer />} onClick={() => void start('booklet')} disabled={off || book.pages.length === 0}>{splitting || people > 1 ? 'Make booklets' : 'Make booklet'}</Button>
        {running && <Button variant="secondary" onClick={() => abort.current?.abort()}>Cancel</Button>}
      </div>
      {running && (
        <div className="tb-export__progress">
          <ProgressBar label="Booklet progress" value={progress ? (progress.done / Math.max(1, progress.total)) * 100 : null} valueText={progress ? `${progress.done} of ${progress.total} pages` : 'Loading'} />
          {mainlyTouch() && <p className="tb-hint">Keep this page open until it&apos;s done.</p>}
          <p data-testid="booklet-status" className="tb-hint">
            {progress ? `Making ${progress.fileName} (${progress.copy + 1} of ${progress.copies}): page ${Math.min(progress.total, progress.done + 1)} of ${progress.total}` : 'Loading fonts and the PDF writer…'}
          </p>
        </div>
      )}
      {status.state === 'cancelled' && <div className="tb-export__notice"><Callout tone="info"><p data-testid="booklet-status" className="tb-export__flat">Cancelled.</p></Callout></div>}
      {status.state === 'error' && <div className="tb-export__notice"><Callout tone="error"><p data-testid="booklet-status" className="tb-export__flat">{status.part ?? `Making the booklet failed: ${status.message}`}</p>
        {folder?.device && !status.part && <p className="tb-export__flat">Your book is safe. The Screen quality takes less of this device&apos;s memory, and may work.</p>}</Callout></div>}
      {status.state === 'done' && (
        <ResultSummary id="booklet" folder={folder} result={status.result} what={status.kind === 'test' ? 'Test sheet' : plural(status.result.files.length, 'PDF')}
          length={(f) => plural(status.hand ? f.pages : f.pages / 2, 'sheet')} />
      )}
    </Card>
  )
}
