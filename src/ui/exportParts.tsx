// What the exports on the Export screen share: running with what a PDF needs, saying why one failed, and showing the result.
import { useRef, useState } from 'react'
import { CircleCheck, FileText, RefreshCw } from 'lucide-react'
import type { MediaItem } from '../core/media'
import type { Book } from '../core/model'
import type { ExportDeps } from '../core/pdf/draw'
import type { ExportResult } from '../core/pdf/plan'
import type { TripFolder } from '../platform/folder'
import { loadPart } from '../platform/latePart'
import { lackingPart } from '../platform/missingPart'
import { noteBack } from './comeBack'
import { Button, Callout } from './kit'
import { useBook } from './useBook'
import { useRestart } from './useRestart'

/** Runs with what an export needs; a part of the app found lacking half-way ends it, rather than leaving holes in the book. */
export async function withDeps<T>(o: { book: Book; items: MediaItem[]; folder: TripFolder | null; folderKey: string }, signal: AbortSignal, run: (deps: ExportDeps, signal: AbortSignal) => Promise<T>): Promise<T> {
  const { createExportDeps } = await loadPart(import('../platform/exportDeps'), 'the PDF writer', signal)
  const stop = new AbortController(), cancel = () => stop.abort()
  let lacking: Error | null = null
  if (signal.aborted) cancel()
  signal.addEventListener('abort', cancel)
  try {
    const deps = await createExportDeps({ ...o, signal: stop.signal, onLacking: (e) => { lacking ??= e; stop.abort() } })
    return await run(deps, stop.signal)
  } catch (e) { throw lacking ?? e } finally { signal.removeEventListener('abort', cancel) }
}

/** The folder's copy of the book goes with an export into it; not when its pages were undone meanwhile, as these files are of no such book. */
export function useSaveWith(): (r: ExportResult) => void {
  const { book, saveProject, canSaveProject } = useBook()
  const pages = useRef(0)
  pages.current = book.pages.length
  return (r) => { if (r.target === 'folder' && canSaveProject && pages.current > 0) void saveProject() }
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`

/** `part`: what to say instead when a part of the app could not be loaded; `reload`: it says to reload the page. */
export interface Failure { message: string; part: string | null; reload: boolean }
/** Null when it was cancelled, or is while it is being found out why it failed. */
export async function failure(e: unknown, { signal }: AbortController): Promise<Failure | null> {
  if (signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return null
  const message = e instanceof Error ? e.message : String(e)
  const cancelled = new Promise<null>((ok) => signal.addEventListener('abort', () => ok(null), { once: true }))
  return Promise.race([lackingPart(message).then((p) => ({ message, part: p?.words ?? null, reload: !!p?.reload })), cancelled])
}

/** Beside words that say to reload the page. `busy`: something else runs that would be lost. */
export function ReloadButton({ folder, folderKey, busy }: { folder: TripFolder | null; folderKey: string; busy: boolean }) {
  const { projectState } = useBook()
  const off = busy || projectState === 'saving'
  const { go, going, problem } = useRestart(off, 'reload the page', () => noteBack({ key: folderKey, ...(folder?.device ? { trip: folder.device } : {}) }))
  return (
    <>
      <div className="tb-row"><Button variant="secondary" icon={<RefreshCw />} disabled={off || going} onClick={() => void go()}>Reload the page</Button></div>
      {problem ? <Callout tone="warning" role="alert"><p>{problem}</p></Callout>
        : folder && <p className="tb-hint">{folder.device ? 'The trip then opens again by itself, on this screen.' : `Then open “${folder.name}” again and press Continue: you come back to this screen.`}</p>}
    </>
  )
}

/**
 * A number input that can be typed into: while it is being edited it shows what was typed, saving only values
 * already within [min, max]; on blur the draft is clamped, saved and replaced by the saved value.
 */
export function LimitedNumber({ label, ariaLabel, bare, value, min, max, step, disabled, onValue }: {
  label?: string; ariaLabel?: string; bare?: boolean; value: number; min: number; max: number; step?: number; disabled: boolean; onValue(n: number): void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = (
    <input className="tb-input tb-export__num" type="number" aria-label={ariaLabel} min={min} max={max} step={step ?? 1} value={draft ?? String(value)} disabled={disabled}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = e.target.value === '' ? NaN : Number(e.target.value)
        if (n >= min && n <= max) onValue(n)
      }}
      onBlur={() => {
        if (draft !== null && draft !== '' && Number.isFinite(Number(draft))) onValue(Math.min(max, Math.max(min, Number(draft))))
        setDraft(null)
      }} />
  )
  return bare ? input : <label className="tb-export__margin"><span>{label}</span>{input}</label>
}

export const artMissing = (names: string[]) => `${plural(names.length, 'paper or illustration', 'papers or illustrations')} of the app missing`

const TEXTS_SHOWN = 8
/** The texts with letters that neither the app nor this device can draw. */
export function LostLetters({ texts }: { texts: string[] }) {
  if (!texts.length) return null
  const more = texts.length - TEXTS_SHOWN
  return (
    <p role="status" data-testid="missing-letters" className="tb-export__missing">
      Some letters can't be printed: {texts.slice(0, TEXTS_SHOWN).join(', ')}{more > 0 ? ` and ${plural(more, 'more text')}` : ''}
    </p>
  )
}

/** `what` was made ("3 PDFs"); `length` says how long a file is; `id` begins the test ids. */
export function ResultSummary({ result, what, folder, length = (f) => plural(f.pages, 'page'), id = 'export' }: {
  result: ExportResult; what: string; folder: TripFolder | null; length?: (f: ExportResult['files'][number]) => string; id?: string
}) {
  const where = result.target === 'folder' ? `saved to ${folder?.name ?? 'the trip folder'}/exports/` : `downloaded as ${result.downloadName}`
  return (
    <div data-testid={`${id}-result`} className="tb-export__result">
      <p className="tb-export__result-head"><CircleCheck className="tb-export__ok" aria-hidden="true" /><span><strong>{what} {where}</strong> in {(result.ms / 1000).toFixed(1)} s.</span></p>
      <ul className="tb-export__files">
        {result.files.map((f) => (
          <li key={f.name} data-testid={`${id}-file`} className="tb-export__file">
            <FileText aria-hidden="true" />
            <span className="tb-export__file-name">{f.name}</span>
            <span className="tb-hint">{length(f)}, {mb(f.size)}</span>
          </li>
        ))}
      </ul>
      {result.missing.length > 0 && (
        <div role="status" className="tb-export__missing">
          <p>{plural(result.missing.length, 'photo')} missing, shown as a grey “Photo missing” box:</p>
          <ul>
            {result.missing.map((m) => <li key={m} data-testid={`${id}-missing`}>{m}</li>)}
          </ul>
        </div>
      )}
      {result.missingStickers.length > 0 && (
        <div role="status" className="tb-export__missing">
          <p>{plural(result.missingStickers.length, 'sticker')} missing (the image could not be found or read), left out of the PDFs:</p>
          <ul>
            {result.missingStickers.map((m) => <li key={m} data-testid={`${id}-missing-sticker`}>{m}</li>)}
          </ul>
        </div>
      )}
      {!!result.missingArt?.length && (
        <div role="status" className="tb-export__missing">
          <p>{artMissing(result.missingArt)} (could not be loaded), left out of the PDFs:</p>
          <ul>
            {result.missingArt.map((m) => <li key={m} data-testid={`${id}-missing-art`}>{m}</li>)}
          </ul>
        </div>
      )}
      <LostLetters texts={result.missingLetters} />
    </div>
  )
}
