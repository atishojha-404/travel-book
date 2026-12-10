// Export screen: print settings (bleed and safe margins), quality, per-person and plain copies, then
// a progress bar with Cancel and a summary of what was made. The PDF code (pdf-lib, HarfBuzz WASM)
// is loaded only when an export starts.
import { useEffect, useRef, useState } from 'react'
import type { MediaItem } from '../core/media'
import type { Book, ExportSettings } from '../core/model'
import { PRINT_MARGIN_LIMITS, setPrintMargins } from '../core/ops'
import { pagesForCopy, plannedCopies, type ExportProgress, type ExportResult } from '../core/pdf/plan'
import { PAGE_PRESETS } from '../core/units'
import type { TripFolder } from '../platform/folder'
import { useBook } from './useBook'

export type RunExport = (book: Book, s: ExportSettings, onProgress: (p: ExportProgress) => void, signal: AbortSignal) => Promise<ExportResult>

interface Props {
  items: MediaItem[]
  folder: TripFolder | null
  folderKey: string
  /** Injected in tests; by default loads the PDF code and runs it in the page. */
  run?: RunExport
}

const browserRun = (items: MediaItem[], folder: TripFolder | null, folderKey: string): RunExport => async (book, s, onProgress, signal) => {
  const [{ exportAll }, { createExportDeps }] = await Promise.all([import('../core/pdf/export'), import('../platform/exportDeps')])
  const deps = await createExportDeps({ book, items, folder, folderKey })
  return exportAll(book, s, deps, folder, onProgress, { signal })
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
const mm = (v: number) => `${+v.toFixed(2)} mm`

export function sizeLabel(book: Book): string {
  const preset = PAGE_PRESETS[book.trim.preset]
  const fits = preset && Math.abs(preset.w - book.trim.w) < 0.01 && Math.abs(preset.h - book.trim.h) < 0.01
  return fits ? preset.label : `${+book.trim.w.toFixed(1)} × ${+book.trim.h.toFixed(1)} mm`
}

type Status =
  | { state: 'idle' }
  | { state: 'running'; progress: ExportProgress | null }
  | { state: 'done'; result: ExportResult }
  | { state: 'cancelled' }
  | { state: 'error'; message: string }

export function ExportScreen({ items, folder, folderKey, run }: Props) {
  const { book, apply, saveProject, canSaveProject } = useBook()
  const [quality, setQuality] = useState<ExportSettings['quality']>('print')
  const [perPerson, setPerPerson] = useState(true)
  const [plain, setPlain] = useState(true)
  const [status, setStatus] = useState<Status>({ state: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const hasCrew = book.crew.length > 0
  const settings: ExportSettings = { quality, coverMode: 'same-pdf', perPerson: perPerson && hasCrew, includePlainCopy: plain }
  const copies = plannedCopies(book, settings)
  const pages = pagesForCopy(book, null).length
  const running = status.state === 'running'
  const toFolder = !!folder?.canWrite

  async function start() {
    const ac = new AbortController()
    abort.current = ac
    setStatus({ state: 'running', progress: null })
    try {
      const result = await (run ?? browserRun(items, folder, folderKey))(book, settings, (p) => { if (!ac.signal.aborted) setStatus({ state: 'running', progress: p }) }, ac.signal)
      setStatus({ state: 'done', result })
      // The folder copy of the book is written on Save and on export (the PDFs are only as good as the
      // project that made them). It asks before replacing a file it has not seen, and a decline is not an error.
      if (result.target === 'folder' && canSaveProject) void saveProject()
    } catch (e) {
      if (ac.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) setStatus({ state: 'cancelled' })
      else setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally {
      if (abort.current === ac) abort.current = null
    }
  }

  const margin = (key: keyof typeof PRINT_MARGIN_LIMITS, label: string) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ minWidth: 170 }}>{label}</span>
      <input type="number" min={PRINT_MARGIN_LIMITS[key][0]} max={PRINT_MARGIN_LIMITS[key][1]} step={0.5} value={book[key]} disabled={running}
        style={{ width: 70 }}
        onChange={(e) => { if (e.target.value !== '') apply(setPrintMargins({ [key]: Number(e.target.value) }), { mergeKey: `margin:${key}` }) }} />
    </label>
  )

  const progress = status.state === 'running' ? status.progress : null
  return (
    <div data-testid="export-screen" style={{ padding: '16px 24px', overflow: 'auto', maxWidth: 760 }}>
      <h2 style={{ marginTop: 0 }}>Export PDFs</h2>

      <fieldset disabled={running} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 16px 14px', marginBottom: 14 }}>
        <legend>Print</legend>
        <p style={{ margin: '4px 0 10px' }}>Page size: <strong>{sizeLabel(book)}</strong> <span style={{ fontSize: 14 }}>(chosen when the book is built)</span></p>
        <div style={{ display: 'grid', gap: 6 }}>
          {margin('bleed', 'Bleed (mm)')}
          {margin('safe', 'Safe margin (mm)')}
          {margin('gutterSafe', 'Gutter safe margin (mm)')}
        </div>
      </fieldset>

      <fieldset disabled={running} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 16px 14px', marginBottom: 14 }}>
        <legend>Copies</legend>
        <div role="radiogroup" aria-label="Quality" style={{ display: 'flex', gap: 18, marginBottom: 8 }}>
          <label><input type="radio" name="quality" checked={quality === 'print'} onChange={() => setQuality('print')} /> Print (300 dpi)</label>
          <label><input type="radio" name="quality" checked={quality === 'screen'} onChange={() => setQuality('screen')} /> Screen (150 dpi, smaller files)</label>
        </div>
        <label style={{ display: 'block' }}>
          <input type="checkbox" checked={perPerson && hasCrew} disabled={!hasCrew} onChange={(e) => setPerPerson(e.target.checked)} />
          {' '}One copy per crew member{hasCrew ? ` (${book.crew.length})` : ' (add the crew first)'}, each with their own dedication page
        </label>
        <label style={{ display: 'block' }}>
          <input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} />
          {' '}Include a plain copy (“This book belongs to the crew”)
        </label>
      </fieldset>

      <p data-testid="export-plan" style={{ margin: '0 0 4px', fontWeight: 600 }}>
        {plural(copies.length, 'PDF')}, {pages} pages each, {sizeLabel(book)} + {mm(book.bleed)} bleed
      </p>
      <p style={{ margin: '0 0 12px', fontSize: 14 }}>
        {toFolder ? `Saved into ${folder!.name}/exports/.` : copies.length > 1 ? 'Downloaded as one zip file.' : 'Downloaded.'}
        {' '}Photos stay on this computer.
      </p>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button type="button" onClick={start} disabled={running || book.pages.length === 0}>Export PDFs</button>
        {running && <button type="button" onClick={() => abort.current?.abort()}>Cancel</button>}
      </div>

      {running && (
        <div style={{ marginTop: 12 }}>
          <progress value={progress?.done ?? 0} max={progress?.total ?? 1} style={{ width: '100%' }} />
          <p data-testid="export-status" style={{ margin: '4px 0', fontSize: 14 }}>
            {progress ? `Making ${progress.fileName} (${progress.copy + 1} of ${progress.copies}): page ${Math.min(progress.total, progress.done + 1)} of ${progress.total}` : 'Loading fonts and the PDF writer…'}
          </p>
        </div>
      )}
      {status.state === 'cancelled' && <p data-testid="export-status" style={{ marginTop: 12 }}>Export cancelled.</p>}
      {status.state === 'error' && <p data-testid="export-status" role="alert" style={{ marginTop: 12 }}>Export failed: {status.message}</p>}
      {status.state === 'done' && <ResultSummary result={status.result} folder={folder} />}
    </div>
  )
}

function ResultSummary({ result, folder }: { result: ExportResult; folder: TripFolder | null }) {
  const n = plural(result.files.length, 'PDF')
  const where = result.target === 'folder' ? `saved to ${folder?.name ?? 'the trip folder'}/exports/` : `downloaded as ${result.downloadName}`
  return (
    <div data-testid="export-result" style={{ marginTop: 14, padding: '10px 14px', border: '1px solid var(--border)', borderRadius: 8 }}>
      <p style={{ margin: '0 0 6px' }}><strong>{n} {where}</strong> in {(result.ms / 1000).toFixed(1)} s.</p>
      <ul style={{ margin: '0 0 6px', paddingLeft: 20, fontSize: 14 }}>
        {result.files.map((f) => <li key={f.name} data-testid="export-file">{f.name}: {plural(f.pages, 'page')}, {mb(f.size)}</li>)}
      </ul>
      {result.missing.length > 0 && (
        <div role="status">
          <p style={{ margin: '6px 0 2px' }}>{plural(result.missing.length, 'photo')} missing, shown as a grey “Photo missing” box:</p>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
            {result.missing.map((m) => <li key={m} data-testid="export-missing">{m}</li>)}
          </ul>
        </div>
      )}
      {result.missingStickers.length > 0 && (
        <div role="status">
          <p style={{ margin: '6px 0 2px' }}>{plural(result.missingStickers.length, 'sticker')} missing (the image could not be found or read), left out of the PDFs:</p>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
            {result.missingStickers.map((m) => <li key={m} data-testid="export-missing-sticker">{m}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}
