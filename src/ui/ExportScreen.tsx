// Export screen: print settings (bleed and safe margins), quality, per-person and plain copies, then
// a progress bar with Cancel and a summary of what was made. The PDF code (pdf-lib, HarfBuzz WASM)
// is loaded only when an export starts.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MediaItem } from '../core/media'
import type { Book, ExportSettings } from '../core/model'
import { setCopyNameOnCover } from '../core/crew'
import { PRINT_MARGIN_LIMITS, setPrintMargins, setPrintShop } from '../core/ops'
import { printShopOf, spineText, spineWidthMm } from '../core/pdf/printShop'
import { maxVolumes, volumeLabel, volumePages } from '../core/pdf/volumes'
import { pagesForCopy, plannedFiles, type ExportProgress, type ExportResult } from '../core/pdf/plan'
import type { PrintIssue } from '../core/printCheck'
import { printerFindings, tooBig } from '../core/printerCheck'
import { printerOf, type ChosenPrinter } from '../core/printerChoice'
import { maxPrinterVolumes, plannedPrinterFiles, printerCounts, printerPages, suggestedVolumes } from '../core/pdf/printerFiles'
import { PAGE_PRESETS, PRINT_SHOP_LIMITS } from '../core/units'
import type { TripFolder } from '../platform/folder'
import { keepAwake } from '../platform/keepAwake'
import { loadPart } from '../platform/latePart'
import type { ShareKind, ShareResult } from '../platform/share'
import { BookOpen, CircleCheck, FileDown, Images } from 'lucide-react'
import { BookletCard, type RunBooklet } from './BookletCard'
import { LimitedNumber, LostLetters, ReloadButton, ResultSummary, artMissing, failure, mb, plural, withDeps, type Failure } from './exportParts'
import { PrintCheck } from './PrintCheck'
import { PrinterCard } from './PrinterCard'
import { useBook } from './useBook'
import { Button, Callout, Card, ProgressBar } from './kit'
import { mainlyTouch } from './touch'

export type RunExport = (book: Book, s: ExportSettings, onProgress: (p: ExportProgress) => void, signal: AbortSignal) => Promise<ExportResult>

export type RunShare = (kind: ShareKind, book: Book, onProgress: (p: { done: number; total: number }) => void, signal: AbortSignal) => Promise<ShareResult>

interface Props {
  items: MediaItem[]
  folder: TripFolder | null
  folderKey: string
  /** Injected in tests; by default loads the PDF code and runs it in the page. */
  run?: RunExport
  /** Injected in tests; by default loads the sharing code (and pdf.js) and runs it in the page. */
  share?: RunShare
  booklet?: RunBooklet
  /** The print check's "Show me": opens Edit at the issue. */
  onShow?(issue: PrintIssue): void
  /** Changes the page size, asking first when pages exist: they are laid out again. */
  onTrim?(trim: Book['trim']): void
  /** Export is the open tab (it stays mounted when hidden): the print check runs only then. */
  active?: boolean
  /** Told when an export starts and ends. */
  onRunning?(running: boolean): void
}

const browserRun = (items: MediaItem[], folder: TripFolder | null, folderKey: string): RunExport => async (book, s, onProgress, signal) => {
  const make = printerOf(book) ? (await loadPart(import('../core/pdf/printerPdf'), 'the PDF writer', signal)).exportForPrinter : (await loadPart(import('../core/pdf/export'), 'the PDF writer', signal)).exportAll
  return withDeps({ book, items, folder, folderKey }, signal, (deps, stop) => make(book, s, deps, folder, onProgress, { signal: stop }))
}

const browserShare = (items: MediaItem[], folder: TripFolder | null, folderKey: string): RunShare => async (kind, book, onProgress, signal) => {
  const { makeShare } = await loadPart(import('../platform/share'), 'the PDF writer', signal)
  return withDeps({ book, items, folder, folderKey }, signal, (deps, stop) => makeShare(kind, book, deps, folder, onProgress, { signal: stop }))
}

const mm = (v: number) => `${+v.toFixed(2)} mm`

export function sizeLabel(book: Book): string {
  const preset = PAGE_PRESETS[book.trim.preset]
  const fits = preset && Math.abs(preset.w - book.trim.w) < 0.01 && Math.abs(preset.h - book.trim.h) < 0.01
  return fits ? preset.label : `${+book.trim.w.toFixed(1)} × ${+book.trim.h.toFixed(1)} mm`
}

const bleedWords = ({ printer: p }: ChosenPrinter) => (p.bleed === 0 ? ', no bleed' : ` + ${mm(p.bleed)} bleed${p.foldBleed ? '' : ', none at the fold'}`)

/** What an export was asked to make, for the result line: separate inside and cover files, volumes, how many copies. */
interface Made { separate: boolean; volumes: boolean; copies: number; printer: ChosenPrinter | null }

type Status =
  | { state: 'idle' }
  | { state: 'running'; progress: ExportProgress | null }
  | { state: 'sharing'; kind: ShareKind; progress: { done: number; total: number } | null }
  | { state: 'shared'; kind: ShareKind; result: ShareResult }
  | { state: 'share-cancelled' }
  | ({ state: 'share-error'; kind: ShareKind } & Failure)
  | { state: 'done'; result: ExportResult; made: Made }
  | { state: 'cancelled' }
  | ({ state: 'error' } & Failure)

export function ExportScreen({ items, folder, folderKey, run, share, booklet, onShow, onTrim, active = true, onRunning }: Props) {
  const { book, apply, saveProject, canSaveProject } = useBook()
  const [quality, setQuality] = useState<ExportSettings['quality']>('print')
  const [perPerson, setPerPerson] = useState(true)
  const [plain, setPlain] = useState(true)
  const [coverMode, setCoverMode] = useState<ExportSettings['coverMode']>('same-pdf')
  const [split, setSplit] = useState(false)
  const [volumesTyped, setVolumesTyped] = useState<number | null>(null)
  const [status, setStatus] = useState<Status>({ state: 'idle' })
  const [folding, setFolding] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const bookletAt = useRef<HTMLDivElement>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const hasCrew = book.crew.length > 0
  const shop = printShopOf(book)
  const printer = useMemo(() => printerOf(book), [book])
  const copyPages = printer ? printerPages(book, null) : pagesForCopy(book, null)
  const pages = printer ? printerCounts(book, printer)[0].pages : copyPages.length
  const maxPages = printer ? printer.kind.most : shop.maxPages
  const overLimit = pages > maxPages
  const volumeMax = printer ? maxPrinterVolumes(book) : maxVolumes(copyPages)
  const suggested = useMemo(() => (printer && overLimit ? suggestedVolumes(book, printer) : 0), [book, printer, overLimit])
  const volumeCount = Math.min(volumeMax, Math.max(2, volumesTyped ?? (printer ? suggested : Math.ceil(pages / shop.maxPages))))
  const splitting = overLimit && split && volumeMax > 1
  const volumes = splitting ? volumePages(book, copyPages, volumeCount) : null
  const separate = printer ? printer.printer.covers === 'separate' : coverMode === 'separate'
  const settings: ExportSettings = {
    quality, coverMode: separate ? 'separate' : 'same-pdf', perPerson: perPerson && hasCrew, includePlainCopy: plain,
    ...(splitting ? { volumes: volumeCount } : {}),
  }
  const files = printer ? plannedPrinterFiles(book, settings, printer) : plannedFiles(book, settings)
  // What the printer counts in each volume (or the whole book).
  const counted = printer ? printerCounts(book, printer, splitting ? volumeCount : 1).map((c) => c.pages) : []
  const copies = perPerson && hasCrew
  const findings = useMemo(() => (printer && active ? printerFindings(book, { quality, perPerson: copies, ...(splitting ? { volumes: volumeCount } : {}) }, printer) : []),
    [book, printer, active, quality, copies, splitting, volumeCount])
  const against = findings.filter((f) => f.severity === 'against').length
  const spinePages = volumes ? volumes[0].length : pages
  const spine = spineWidthMm(spinePages, book.printShop)
  const spineNote = spineText(book.title, volumes ? 1 : null, spine.mm, book.trim.h, spinePages)
  const exporting = status.state === 'running'
  const sharing = status.state === 'sharing'
  const running = exporting || sharing || folding
  const toFolder = !!folder?.canWrite

  async function start() {
    const made: Made = { separate, printer, volumes: !!volumes, copies: new Set(files.map((f) => f.member?.id ?? null)).size }
    const ac = new AbortController()
    abort.current = ac
    setStatus({ state: 'running', progress: null })
    try {
      const result = await (run ?? browserRun(items, folder, folderKey))(book, settings, (p) => { if (!ac.signal.aborted) setStatus({ state: 'running', progress: p }) }, ac.signal)
      setStatus({ state: 'done', result, made })
      // The folder copy of the book is written on Save and on export (the PDFs are only as good as the
      // project that made them). It asks before replacing a file it has not seen, and a decline is not an error.
      if (result.target === 'folder' && canSaveProject) void saveProject()
    } catch (e) {
      const f = await failure(e, ac)
      setStatus(f ? { state: 'error', ...f } : { state: 'cancelled' })
    } finally {
      if (abort.current === ac) abort.current = null
    }
  }

  // A phone that goes to sleep stops what it is doing.
  useEffect(() => (running ? keepAwake() : undefined), [running])
  useEffect(() => onRunning?.(running), [running]) // eslint-disable-line react-hooks/exhaustive-deps

  async function startShare(kind: ShareKind) {
    const ac = new AbortController()
    abort.current = ac
    setStatus({ state: 'sharing', kind, progress: null })
    try {
      const result = await (share ?? browserShare(items, folder, folderKey))(kind, book, (p) => { if (!ac.signal.aborted) setStatus({ state: 'sharing', kind, progress: p }) }, ac.signal)
      setStatus({ state: 'shared', kind, result })
    } catch (e) {
      const f = await failure(e, ac)
      setStatus(f ? { state: 'share-error', kind, ...f } : { state: 'share-cancelled' })
    } finally {
      if (abort.current === ac) abort.current = null
    }
  }

  const margin = (key: keyof typeof PRINT_MARGIN_LIMITS, label: string) => (
    <label className="tb-export__margin">
      <span>{label}</span>
      <input className="tb-input tb-export__num" type="number" min={PRINT_MARGIN_LIMITS[key][0]} max={PRINT_MARGIN_LIMITS[key][1]} step={0.5} value={book[key]} disabled={running}
        onChange={(e) => { if (e.target.value !== '') apply(setPrintMargins({ [key]: Number(e.target.value) }), { mergeKey: `margin:${key}` }) }} />
    </label>
  )

  const shopNumber = (key: keyof typeof PRINT_SHOP_LIMITS, label: string, value: number, onValue: (n: number) => void, step = 1) => (
    <LimitedNumber label={label} value={value} min={PRINT_SHOP_LIMITS[key][0]} max={PRINT_SHOP_LIMITS[key][1]} step={step} disabled={running} onValue={onValue} />
  )

  const big = status.state === 'done' && status.made.printer ? tooBig(status.result.files, status.made.printer) : []
  const taker = printer ? printer.printer.name : 'your shop'
  const volumeSplit = overLimit && (
    <div className="tb-export__shop">
      <p className="tb-export__note">This book has {pages} pages; {taker} takes up to {maxPages}</p>
      {volumeMax > 1 && (
        <div className="tb-export__choice">
          <input id="split-volumes" type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
          <label htmlFor="split-volumes">Split into</label>
          <LimitedNumber ariaLabel="Number of volumes" bare value={volumeCount} min={2} max={volumeMax} disabled={!split || running} onValue={setVolumesTyped} />
          <span>volumes</span>
        </div>
      )}
      {volumes && (
        <ul className="tb-export__files">
          {volumes.map((v, i) => (
            <li key={i}>
              {volumeLabel(i + 1, v)} — {plural(counted[i] ?? v.length, 'page')}
              {!printer && coverMode === 'separate' && !spine.typed && `, spine ${spineWidthMm(v.length, book.printShop).mm.toFixed(1)} mm`}
              {(counted[i] ?? v.length) > maxPages && <span className="tb-export__note"> Volume {i + 1} has {counted[i] ?? v.length} pages; {taker} takes up to {maxPages}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  const progress = status.state === 'running' ? status.progress : null
  const reload = <ReloadButton folder={folder} folderKey={folderKey} busy={running} />
  const shareProgress = status.state === 'sharing' ? status.progress : null
  return (
    <div data-testid="export-screen" className="tb-page tb-export">
      <h2 className="tb-export__title">Export PDFs</h2>

      <PrinterCard disabled={running} findings={findings} counts={[...new Set(counted)]} onTrim={onTrim} onShow={onShow} onPrintQuality={() => setQuality('print')}
        onBooklet={() => { bookletAt.current?.scrollIntoView?.({ block: 'start' }); bookletAt.current?.focus({ preventScroll: true }) }} />

      <PrintCheck active={active} items={items} copies={perPerson && hasCrew} onShow={onShow} />

      <Card title="Print">
        <fieldset disabled={running} className="tb-export__fieldset">
          <legend className="tb-export__legend">Print settings</legend>
          <p className="tb-export__size">Page size: <strong>{sizeLabel(book)}</strong> <span className="tb-hint">(chosen when the book is built)</span></p>
          <div className="tb-export__margins">
            {margin('bleed', 'Bleed (mm)')}
            {margin('safe', 'Safe margin (mm)')}
            {margin('gutterSafe', 'Gutter safe margin (mm)')}
          </div>
          {printer && <p className="tb-hint tb-export__note">The files for {printer.printer.name} get the bleed it asks for, whatever is set here.</p>}
        </fieldset>
      </Card>

      <Card title="Copies">
        <fieldset disabled={running} className="tb-export__fieldset">
          <legend className="tb-export__legend">Copies and quality</legend>
          <div role="radiogroup" aria-label="Quality" className="tb-export__choices tb-export__choices--row">
            <label className="tb-export__choice"><input type="radio" name="quality" checked={quality === 'print'} onChange={() => setQuality('print')} /> Print (300 dpi)</label>
            <label className="tb-export__choice"><input type="radio" name="quality" checked={quality === 'screen'} onChange={() => setQuality('screen')} /> Screen (150 dpi, smaller files)</label>
          </div>
          <div className="tb-export__choices">
            <label className="tb-export__choice">
              <input type="checkbox" checked={perPerson && hasCrew} disabled={!hasCrew} onChange={(e) => setPerPerson(e.target.checked)} />
              <span>One copy per crew member{hasCrew ? ` (${book.crew.length})` : ' (add the crew first)'}, each with their own dedication page and cover</span>
            </label>
            <label className="tb-export__choice">
              <input type="checkbox" checked={book.copyNameOnCover !== false} disabled={running || !hasCrew || !perPerson}
                onChange={(e) => apply(setCopyNameOnCover(e.target.checked))} />
              <span>Put each friend's name on their cover</span>
            </label>
            <label className="tb-export__choice">
              <input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} />
              <span>Include a plain copy (“This book belongs to the crew”)</span>
            </label>
          </div>
        </fieldset>
      </Card>

      {printer ? volumeSplit && <Card title="Volumes"><fieldset disabled={running} className="tb-export__fieldset"><legend className="tb-export__legend">Volumes</legend>{volumeSplit}</fieldset></Card> : <Card title="Print shop">
        <fieldset disabled={running} className="tb-export__fieldset">
          <legend className="tb-export__legend">Print shop</legend>
          <div role="radiogroup" aria-label="Cover" className="tb-export__choices tb-export__choices--row">
            <label className="tb-export__choice"><input type="radio" name="cover-mode" checked={coverMode === 'same-pdf'} onChange={() => setCoverMode('same-pdf')} /> Inside the book</label>
            <label className="tb-export__choice"><input type="radio" name="cover-mode" checked={coverMode === 'separate'} onChange={() => setCoverMode('separate')} /> Separate cover for a print shop</label>
          </div>
          {coverMode === 'separate' && (
            <div className="tb-export__shop">
              <div role="radiogroup" aria-label="Binding" className="tb-export__choices tb-export__choices--row">
                <label className="tb-export__choice"><input type="radio" name="binding" checked={shop.binding === 'softcover'} onChange={() => apply(setPrintShop({ binding: 'softcover' }))} /> Softcover</label>
                <label className="tb-export__choice"><input type="radio" name="binding" checked={shop.binding === 'hardcover'} onChange={() => apply(setPrintShop({ binding: 'hardcover' }))} /> Hardcover</label>
              </div>
              <div className="tb-export__margins">
                {shopNumber('spineMm', 'Spine width (mm)', spine.mm, (n) => apply(setPrintShop({ spineMm: n }), { mergeKey: 'printShop:spineMm' }), 0.1)}
                {shop.binding === 'hardcover' && shopNumber('wrapMm', 'Wrap edge (mm)', shop.wrapMm, (n) => apply(setPrintShop({ wrapMm: n }), { mergeKey: 'printShop:wrapMm' }), 0.5)}
              </div>
              <p className="tb-hint tb-export__note">
                {spine.typed ? `your value${volumes ? ' · Used for every volume' : ''}`
                  : volumes ? "Volume 1's spine; each volume gets its own" : 'worked out from the page count'}
              </p>
              {spine.typed && <Button variant="secondary" onClick={() => apply(setPrintShop({ spineMm: undefined }))} disabled={running}>Use the worked-out width</Button>}
              {spineNote.reason === 'thin-book' && <p className="tb-hint tb-export__note">No title on the spine: 80 pages or fewer</p>}
              {spine.estimate && <p className="tb-hint tb-export__note">Estimate — check your print shop's calculator</p>}
              {(spineNote.reason === 'cut' || spineNote.reason === 'narrow') && <p className="tb-hint tb-export__note">The spine is too narrow for its full title</p>}
              {shop.binding === 'hardcover' && <p className="tb-hint tb-export__note">Hardcover shops differ: check the spine and wrap against your shop's template.</p>}
            </div>
          )}
          <p className="tb-export__size">{plural(pages, 'page')}</p>
          <div className="tb-export__margins">
            {shopNumber('maxPages', 'Most pages your shop takes', shop.maxPages, (n) => apply(setPrintShop({ maxPages: Math.round(n) }), { mergeKey: 'printShop:maxPages' }))}
          </div>
          {volumeSplit}
        </fieldset>
      </Card>}

      <div className="tb-export__plan">
        <p data-testid="export-plan" className="tb-export__plan-main">
          {plural(files.length, separate ? 'file' : 'PDF')}{volumes ? '' : printer && separate ? `, ${pages} pages and a cover` : `, ${pages} pages each`}, {sizeLabel(book)}{printer ? bleedWords(printer) : ` + ${mm(book.bleed)} bleed`}
        </p>
        <p className="tb-hint tb-export__plan-sub">
          {toFolder ? `Saved into ${folder!.name}/exports/.` : files.length > 1 ? 'Downloaded as one zip file.' : 'Downloaded.'}
          {' '}Photos stay on this device.
        </p>
        {printer && against > 0 && <p data-testid="export-against" className="tb-printer__against">{plural(against, 'thing')} {against === 1 ? 'goes' : 'go'} against {printer.printer.name}’s rules: see the top of this page.</p>}
      </div>

      <div className="tb-row">
        <Button variant="primary" size="lg" icon={<FileDown />} onClick={start} disabled={running || book.pages.length === 0}>Export PDFs</Button>
        {exporting && <Button variant="secondary" size="lg" onClick={() => abort.current?.abort()}>Cancel</Button>}
      </div>

      {exporting && (
        <div className="tb-export__progress">
          <ProgressBar
            label="Export progress"
            value={progress ? (progress.done / Math.max(1, progress.total)) * 100 : null}
            valueText={progress ? `${progress.done} of ${progress.total} pages` : 'Loading'}
          />
          {mainlyTouch() && <p className="tb-hint">Keep this page open until it&apos;s done.</p>}
          <p data-testid="export-status" className="tb-hint">
            {progress ? `Making ${progress.fileName} (${progress.copy + 1} of ${progress.copies}): page ${Math.min(progress.total, progress.done + 1)} of ${progress.total}` : 'Loading fonts and the PDF writer…'}
          </p>
        </div>
      )}
      {status.state === 'cancelled' && <div className="tb-export__notice"><Callout tone="info"><p data-testid="export-status" className="tb-export__flat">Export cancelled.</p></Callout></div>}
      {status.state === 'error' && <div className="tb-export__notice"><Callout tone="error"><p data-testid="export-status" className="tb-export__flat">{status.part ?? `Export failed: ${status.message}`}</p>
        {folder?.device && !status.part && <p className="tb-export__flat">Your book is safe. The Screen quality takes less of this device&apos;s memory, and may work.</p>}</Callout>{status.reload && reload}</div>}
      {status.state === 'done' && <ResultSummary result={status.result} what={madeLine(status.result.files.length, status.made)} folder={folder} />}
      {big.length > 0 && <Callout tone="warning"><p data-testid="export-too-big" className="tb-export__flat">Bigger than {status.state === 'done' && status.made.printer!.printer.name} says it takes: {big.join(', ')}. Fewer photos, or volumes, make smaller files.</p></Callout>}

      <div ref={bookletAt} tabIndex={-1} className="tb-printer__booklet">
        <BookletCard items={items} folder={folder} folderKey={folderKey} run={booklet} copies={{ quality, perPerson: perPerson && hasCrew, includePlainCopy: plain }}
          blocked={exporting || sharing} onRunning={setFolding} />
      </div>

      <Card title="Share without printing">
        <p className="tb-export__note">For friends who won't print: a book to flip through in any browser, or pictures of each spread to send in a chat.</p>
        <p className="tb-hint">Send the flipbook as a file; your friends open it in a browser.</p>
        <div className="tb-row">
          <Button variant="secondary" icon={<BookOpen />} onClick={() => void startShare('flipbook')} disabled={running || book.pages.length === 0}>Make flipbook</Button>
          <Button variant="secondary" icon={<Images />} onClick={() => void startShare('spreads')} disabled={running || book.pages.length === 0}>Make spread images</Button>
          {sharing && <Button variant="secondary" onClick={() => abort.current?.abort()}>Cancel</Button>}
        </div>
        {sharing && (
          <div className="tb-export__progress">
            <ProgressBar
              label="Share progress"
              value={shareProgress && shareProgress.done < shareProgress.total ? (shareProgress.done / Math.max(1, shareProgress.total)) * 100 : null}
              valueText={shareProgress && shareProgress.done < shareProgress.total ? `${shareProgress.done} of ${shareProgress.total} steps` : shareProgress ? 'Finishing' : 'Loading'}
            />
            <p data-testid="share-status" className="tb-hint">{shareProgress && shareProgress.done < shareProgress.total ? `Making the ${status.kind === 'flipbook' ? 'flipbook' : 'spread images'}: step ${shareProgress.done + 1} of ${shareProgress.total}` : shareProgress ? 'Finishing…' : 'Loading the PDF writer…'}</p>
          </div>
        )}
        {status.state === 'share-cancelled' && <div className="tb-export__notice"><Callout tone="info"><p data-testid="share-notice" className="tb-export__flat">Cancelled. Nothing was made.</p></Callout></div>}
        {status.state === 'share-error' && <div className="tb-export__notice"><Callout tone="error"><p data-testid="share-notice" className="tb-export__flat">{status.part ?? `Making the ${status.kind === 'flipbook' ? 'flipbook' : 'spread images'} failed: ${status.message}`}</p></Callout>{status.reload && reload}</div>}
        {status.state === 'shared' && (
          <div data-testid="share-result" className="tb-export__result">
            <p className="tb-export__result-head"><CircleCheck className="tb-export__ok" aria-hidden="true" /><span>
              <strong>{status.kind === 'flipbook' ? 'Flipbook made' : 'Spread images made'}: {status.result.name} ({mb(status.result.size)})</strong>
              {' '}{status.result.target === 'folder' ? `saved to ${folder?.name ?? 'the trip folder'}/exports/` : 'downloaded'}.
            </span></p>
            {status.result.overSize && <p className="tb-hint">It's over 20 MB, so some chat apps won't send it; send the spread images a few at a time instead.</p>}
            {status.result.missing.length > 0 && <p className="tb-hint">{plural(status.result.missing.length, 'photo')} missing, shown as a grey “Photo missing” box: {status.result.missing.join(', ')}</p>}
            {status.result.missingStickers.length > 0 && <p className="tb-hint">{plural(status.result.missingStickers.length, 'sticker')} missing, left out: {status.result.missingStickers.join(', ')}</p>}
            {!!status.result.missingArt?.length && <p className="tb-hint">{artMissing(status.result.missingArt)}, left out: {status.result.missingArt.join(', ')}</p>}
            <LostLetters texts={status.result.missingLetters} />
          </div>
        )}
      </Card>
    </div>
  )
}

/** "3 PDFs", or in separate mode what the files are: "6 files: inside and cover for each of 3 copies,". */
function madeLine(count: number, made: Made): string {
  if (!made.separate) return plural(count, 'PDF')
  const each = made.volumes
    ? ` for each volume${made.copies > 1 ? ` of ${made.copies} copies` : ''}`
    : made.copies > 1 ? ` for each of ${made.copies} copies` : ''
  return `${plural(count, 'file')}: inside and cover${each},`
}
