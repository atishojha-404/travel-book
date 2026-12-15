// "Check before printing" on Export: the quick checks at once, then the slow ones (dark and missing photos) from
// the cached thumbnails. It re-runs by itself while the book changes, and never holds up the export.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Info, RefreshCw, TriangleAlert } from 'lucide-react'
import type { MediaItem } from '../core/media'
import type { Book } from '../core/model'
import { printCheck, type CheckId, type PrintIssue } from '../core/printCheck'
import { useAssets } from './assets'
import { Button, Card } from './kit'
import { asyncChecks, type DecodePixels } from './printCheckAsync'
import { useBook } from './useBook'

const DEBOUNCE_MS = 300
const CHECK_ORDER: CheckId[] = ['blurry', 'edge', 'fold', 'tiny', 'dark', 'empty', 'missing']

interface Props {
  items: MediaItem[]
  /** Export's "one copy per crew member": check each member's own cover too. */
  copies: boolean
  /** Opens Edit at the issue; without it, rows have no "Show me". */
  onShow?(issue: PrintIssue): void
  /** Injected in tests; by default the thumbnail is drawn into a canvas. */
  decode?: DecodePixels
}

/** Both lists as one, in page order (personal-copy covers after the back), then element order, then check order. */
function merge(book: Book, quick: PrintIssue[], slow: PrintIssue[]): PrintIssue[] {
  const pageRank = new Map(book.pages.map((p, i) => [p.id, i]))
  const crewRank = new Map(book.crew.map((m, i) => [m.id, i]))
  const rank = (i: PrintIssue) => {
    if (i.pageId !== null) return pageRank.get(i.pageId) ?? book.pages.length
    // A copy cover's key is `<check>:copy-<member id>:<stable>`.
    const member = i.key.split(':')[1]?.slice('copy-'.length) ?? ''
    return book.pages.length + 1 + (crewRank.get(member) ?? book.crew.length)
  }
  const elRank = (i: PrintIssue) => {
    if (i.pageId === null || i.elId === null) return -1
    return book.pages[pageRank.get(i.pageId) ?? -1]?.elements.findIndex((e) => e.id === i.elId) ?? -1
  }
  return [...quick, ...slow]
    .map((issue, n) => ({ issue, n }))
    .sort((a, b) => rank(a.issue) - rank(b.issue) || elRank(a.issue) - elRank(b.issue)
      || CHECK_ORDER.indexOf(a.issue.check) - CHECK_ORDER.indexOf(b.issue.check) || a.n - b.n)
    .map((x) => x.issue)
}

/** What a finished slow run was for: its results only count while all of these are unchanged. */
interface Run { book: Book; items: MediaItem[]; copies: boolean; round: number }
const same = (a: Run, b: Run) => a.book === b.book && a.items === b.items && a.copies === b.copies && a.round === b.round

export function PrintCheck({ items, copies, onShow, decode }: Props) {
  const { book } = useBook()
  const assets = useAssets()
  const [round, setRound] = useState(0) // "Check again"
  const [result, setResult] = useState<{ run: Run; issues: PrintIssue[] } | null>(null)
  const [progress, setProgress] = useState<{ run: Run; done: number; total: number } | null>(null)
  const lastRound = useRef<number | null>(null)

  const quick = useMemo(() => printCheck(book, items, { copies }), [book, items, copies, round]) // eslint-disable-line react-hooks/exhaustive-deps
  const run: Run = useMemo(() => ({ book, items, copies, round }), [book, items, copies, round])

  useEffect(() => {
    // The first run and "Check again" start at once; edits to the book wait until they pause.
    const wait = lastRound.current === run.round ? DEBOUNCE_MS : 0
    lastRound.current = run.round
    const ac = new AbortController()
    const timer = setTimeout(() => {
      asyncChecks(run.book, assets, { copies: run.copies, decode, signal: ac.signal, onProgress: (done, total) => { if (!ac.signal.aborted) setProgress({ run, done, total }) } })
        .then((issues) => { if (!ac.signal.aborted) setResult({ run, issues }) })
        .catch(() => {
          // A newer run took over; any other failure leaves the quick results standing on their own.
          if (!ac.signal.aborted) setResult({ run, issues: [] })
        })
    }, wait)
    return () => { clearTimeout(timer); ac.abort() }
  }, [run, assets, decode])

  const slow = result && same(result.run, run) ? result.issues : null
  const issues = slow ? merge(book, quick, slow) : null
  const step = progress && same(progress.run, run) ? progress : null

  let status: string
  if (!issues) status = step ? `Checking… (${step.done} of ${step.total})` : 'Checking…'
  else if (issues.length === 0) status = 'All clear: nothing should surprise you in print'
  else status = issues.length === 1 ? '1 thing to look at' : `${issues.length} things to look at`

  return (
    <Card title="Check before printing" className="tb-check"
      actions={<Button variant="ghost" size="sm" icon={<RefreshCw />} onClick={() => setRound((r) => r + 1)}>Check again</Button>}>
      <p data-testid="print-check-status" role="status" className={issues && issues.length === 0 ? 'tb-check__status tb-check__status--clear' : 'tb-check__status'}>{status}</p>
      {issues && issues.length > 0 && (
        <ul aria-label="Print issues" className="tb-check__list">
          {issues.map((i) => (
            <li key={i.key} data-testid="print-issue" className={`tb-check__row tb-check__row--${i.severity}`}>
              <span className="tb-check__severity">
                {i.severity === 'warn' ? <TriangleAlert aria-hidden="true" /> : <Info aria-hidden="true" />}
                {i.severity === 'warn' ? 'Fix before printing' : 'Worth a look'}
              </span>
              <span className="tb-check__label">{i.label}</span>
              <span className="tb-check__message">{i.message}</span>
              {i.pageId !== null && onShow && <Button variant="secondary" size="sm" className="tb-check__show" onClick={() => onShow(i)}>Show me</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
