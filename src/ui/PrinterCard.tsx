// "Where will you print this?" on the Export screen: who prints the book, what that printer asks for, what the app can't do
// of it, and the book checked against its rules.
import { useRef, useState, type ReactNode } from 'react'
import { CircleCheck, Info, TriangleAlert } from 'lucide-react'
import type { Book } from '../core/model'
import { setPrintMargins } from '../core/ops'
import { coverPlan } from '../core/pdf/printerFiles'
import type { PrintIssue } from '../core/printCheck'
import { AT_HOME, MEASURE_LIMITS, confirmSize, measureFor, printerOf, rulesChanged, setMeasure, setPrinter, sizeConfirmed, unknownPrinter, type ChosenPrinter } from '../core/printerChoice'
import type { Finding } from '../core/printerCheck'
import { NOT_OFFERED, PRINTERS, asksOf } from '../core/printers'
import { PAGE_PRESETS } from '../core/units'
import { plural } from './exportParts'
import { Button, Callout, Card } from './kit'
import { useBook } from './useBook'

interface Props {
  disabled: boolean
  findings: Finding[]
  /** The page counts of the files with the pages in them, without repeats: each has a cover of its own size. */
  counts: number[]
  /** The app's page size change, with its question; without it none is offered. */
  onTrim?(trim: Book['trim']): void
  onShow?(issue: PrintIssue): void
  onPrintQuality(): void
  onBooklet(): void
}

const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
const Out = ({ url, children }: { url: string; children: ReactNode }) => <a href={url} target="_blank" rel="noopener noreferrer">{children}</a>

export function PrinterCard(props: Props) {
  const { disabled, onBooklet } = props
  const { book, apply } = useBook()
  const chosen = printerOf(book), unknown = unknownPrinter(book)
  const at = chosen ? chosen.printer.id : book.printer?.id === AT_HOME ? AT_HOME : null
  const choice = (id: string | null, name: string, hint: string) => (
    <label key={id ?? 'other'} className="tb-export__choice">
      <input type="radio" name="printer" checked={at === id} onChange={() => apply(setPrinter(id))} />
      <span>{name} <span className="tb-hint">{hint}</span></span>
    </label>
  )
  return (
    <Card title="Where will you print this?" className="tb-printer">
      {unknown && (
        <Callout tone="warning">
          <p className="tb-export__flat" data-testid="printer-unknown">This book was made for a printer (“{book.printer!.id}{book.printer!.kind ? `, ${book.printer!.kind}` : ''}”) that this version of the app has no rules for. The settings of Another printer are used.</p>
          <Button size="sm" disabled={disabled} onClick={() => apply(setPrinter(null))}>Use Another printer</Button>
        </Callout>
      )}
      <fieldset disabled={disabled} className="tb-export__fieldset">
        <legend className="tb-export__legend">Where will you print this?</legend>
        <div role="radiogroup" aria-label="Printer" className="tb-export__choices">
          {choice(null, 'Another printer', 'You set what it asks for, below.')}
          {PRINTERS.map((p) => choice(p.id, p.name, `${p.kinds.length > 2 ? 'Soft, hard and layflat books' : 'Hardcover books'}, sent as ${p.covers === 'inside' ? 'one PDF' : 'two PDFs'}.`))}
          {choice(AT_HOME, 'At home', 'A booklet to fold and staple.')}
        </div>
      </fieldset>
      {at === AT_HOME && <div className="tb-printer__part"><Button onClick={onBooklet}>Go to the booklet</Button></div>}
      {chosen && <ForPrinter {...props} chosen={chosen} />}
      <details className="tb-printer__more">
        <summary>Looking for {NOT_OFFERED.map((n) => n.name).join(' or ')}?</summary>
        <ul>
          {NOT_OFFERED.map((n) => <li key={n.name}><Out url={n.url}>{n.name}</Out> {n.why}. (Read on {day(n.checked)}.)</li>)}
        </ul>
      </details>
    </Card>
  )
}

function ForPrinter({ chosen, disabled, findings, counts, onTrim, onShow, onPrintQuality }: Props & { chosen: ChosenPrinter }) {
  const { book, apply } = useBook()
  const { printer, kind } = chosen
  const against = findings.filter((f) => f.severity === 'against').length
  const status = useRef<HTMLParagraphElement>(null)
  /** For a button that goes away with what it puts right: the focus goes to the line that says how the book stands now. */
  const settle = (act: () => void) => () => { act(); status.current?.focus() }

  const wayOut = (f: Finding): ReactNode => {
    if (f.id === 'size' || f.id === 'size-own') return (
      <>
        <label className="tb-export__choice">
          <input type="checkbox" checked={sizeConfirmed(book)} disabled={disabled} onChange={(e) => apply(confirmSize(e.target.checked))} />
          <span>I have seen {+book.trim.w.toFixed(1)} × {+book.trim.h.toFixed(1)} mm on {printer.name}’s own page</span>
        </label>
        {f.id === 'size' && onTrim && (
          <>
            <SizeChange key={`${printer.id} ${kind.id}`} book={book} chosen={chosen} disabled={disabled} onTrim={onTrim} />
            {book.safe < printer.safe && <span className="tb-hint">Set the safe margin to {printer.safe} mm first (below), so that the new pages keep to it.</span>}
          </>
        )}
      </>
    )
    if (f.id === 'quality') return <Button size="sm" disabled={disabled} onClick={settle(onPrintQuality)}>Use Print quality</Button>
    if (f.id === 'fold') {
      const flat = printer.kinds.find((k) => !k.noSpreads)
      return (
        <>
          {f.show && onShow && <Button size="sm" onClick={() => onShow(f.show!)}>Show the first</Button>}
          {flat && <Button size="sm" disabled={disabled} onClick={settle(() => apply(setPrinter(printer.id, flat.id)))}>Choose {flat.label}</Button>}
          <span className="tb-hint">{flat ? `${flat.label} books are made for such pictures. Or keep this kind of book: in` : 'In'} Edit, choose the picture and press “Back to one page”.</span>
        </>
      )
    }
    return f.id === 'edge' ? <EdgeWays finding={f} chosen={chosen} disabled={disabled} onShow={onShow} /> : null
  }
  const cannot = (
    <ul className="tb-printer__list" data-testid="printer-cannot">
      {printer.cannot.map((a) => <li key={a}>{a}</li>)}
      <li>How sharp your photos are is told under Check before printing, below. Faces near an edge or the fold are not looked for.</li>
    </ul>
  )

  return (
    <div className="tb-printer__part">
      {rulesChanged(book) && (
        <Callout tone="warning">
          <p className="tb-export__flat" data-testid="printer-rules">The app’s rules for {printer.name} are not the ones this book was set up with. {printer.changed ?? 'Its files may come out differently.'} Files you make now follow the rules below.</p>
          <Button size="sm" disabled={disabled} onClick={() => apply(setPrinter(printer.id, kind.id))}>OK</Button>
        </Callout>
      )}
      <fieldset disabled={disabled} className="tb-export__fieldset">
        <legend className="tb-export__legend">Kind of book</legend>
        <div role="radiogroup" aria-label="Kind of book" className="tb-export__choices tb-export__choices--row">
          {printer.kinds.map((k) => (
            <label key={k.id} className="tb-export__choice"><input type="radio" name="printer-kind" checked={k.id === kind.id} onChange={() => apply(setPrinter(printer.id, k.id))} /> {k.label}</label>
          ))}
        </div>
      </fieldset>

      <h3>Your book against its rules</h3>
      <p ref={status} tabIndex={-1} role="status" data-testid="printer-status" className="tb-printer__status">
        {against ? `${plural(against, 'thing')} to put right for ${printer.name}`
          : <><CircleCheck className="tb-export__ok" aria-hidden="true" /> <span>Nothing the app can check goes against the rules. It can’t meet or check these:</span></>}
      </p>
      {!against && cannot}
      {findings.length > 0 && (
        <ul aria-label="Printer rules" className="tb-check__list">
          {findings.map((f, i) => (
            // The tick for the page size is one box, whichever way it stands: it keeps its place and the focus.
            <li key={f.id === 'size-own' ? 'size0' : `${f.id}${findings.slice(0, i).filter((x) => x.id === f.id).length}`} data-testid={`printer-${f.id}`} className={`tb-check__row tb-check__row--${f.severity === 'against' ? 'warn' : 'note'}`}>
              <span className="tb-check__severity">{f.severity === 'against' ? <><TriangleAlert aria-hidden="true" />Put right</> : <><Info aria-hidden="true" />Good to know</>}</span>
              <span className="tb-printer__text">{f.text}</span>
              <span className="tb-printer__ways">{wayOut(f)}</span>
            </li>
          ))}
        </ul>
      )}
      {against > 0 && <><p className="tb-export__flat">The app can’t meet or check these:</p>{cannot}</>}
      {printer.cover && counts.map((pages) => <CoverFields key={pages} pages={pages} chosen={chosen} disabled={disabled} />)}

      <h3>What {printer.name} asks for</h3>
      <p className="tb-hint tb-export__note">The app makes the files in this form. The page size, things near an edge or the fold, photos that are too small and files that come out too big are yours to put right.</p>
      <ul className="tb-printer__list">{asksOf(printer, kind).map((a) => <li key={a}>{a}</li>)}</ul>
      <p className="tb-printer__source">
        Rules read on {day(printer.checked)}; they may have changed since. <strong>Check their page before you pay</strong>:
      </p>
      <ul className="tb-printer__list">{printer.links.map((l) => <li key={l.url}><Out url={l.url}>{l.label}</Out></li>)}</ul>
      <p className="tb-hint tb-export__note">Travel Book has nothing to do with {printer.name}, and nobody there has seen its files. Look at the printer’s own preview, and order one copy first.</p>
    </div>
  )
}

/** Something too near an edge: the margin set for the pages to come, and what is too near now, page by page. */
function EdgeWays({ finding, chosen: { printer, kind }, disabled, onShow }: { finding: Finding; chosen: ChosenPrinter; disabled: boolean; onShow?(issue: PrintIssue): void }) {
  const { book, apply } = useBook()
  const short = book.safe < printer.safe || book.gutterSafe < kind.fold
  const [open, setOpen] = useState(!short), summary = useRef<HTMLElement>(null)
  const set = () => {
    apply(setPrintMargins({ safe: Math.max(book.safe, printer.safe), gutterSafe: Math.max(book.gutterSafe, kind.fold) }))
    setOpen(true)
    summary.current?.focus() // the button goes
  }
  return (
    <>
      {finding.show && onShow && <Button size="sm" onClick={() => onShow(finding.show!)}>Show the first</Button>}
      {short && <Button size="sm" disabled={disabled} onClick={set}>Set the {book.gutterSafe < kind.fold ? 'margins' : 'safe margin'} to {printer.safe} mm</Button>}
      <span className="tb-hint">
        {short ? 'The pages stay as they are: it moves the guide lines in Edit, and counts when pages are laid out again.'
          : 'The margin is set, but these are still too near. In Edit, move them inside the guide lines or make them smaller. Or press “Rebuild layout” in Pick: it lays out every page again and replaces your page edits.'}
      </span>
      <details className="tb-printer__where" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary ref={summary}>What is too near, page by page</summary>
        <ul>
          {finding.where?.map(({ label, what, show }) => (
            <li key={label}>
              <span>{label}: {what}</span>
              {show && onShow && <Button size="sm" aria-label={`Show ${label.replace(/^[A-Z]/, (c) => c.toLowerCase())}`} onClick={() => onShow(show)}>Show</Button>}
            </li>
          ))}
        </ul>
      </details>
    </>
  )
}

/** The printer's sizes, and the change to one of them; the app asks before it lays the pages out again. */
function SizeChange({ book, chosen: { printer, kind }, disabled, onTrim }: { book: Book; chosen: ChosenPrinter; disabled: boolean; onTrim(t: Book['trim']): void }) {
  const shape = (s: { w: number; h: number }) => Math.abs(Math.log((s.w / s.h) / (book.trim.w / book.trim.h))) * 2 + Math.abs(Math.log((s.w * s.h) / (book.trim.w * book.trim.h)))
  const nearest = kind.sizes.reduce((best, s, i) => (shape(s) < shape(kind.sizes[best]) ? i : best), 0)
  const [picked, setPicked] = useState(nearest)
  const { w, h } = kind.sizes[picked]
  const preset = Object.entries(PAGE_PRESETS).find(([, p]) => p.w === w && p.h === h)?.[0] ?? 'custom'
  return (
    <>
      <select className="tb-select" aria-label={`Sizes ${printer.name} lists`} value={picked} disabled={disabled} onChange={(e) => setPicked(Number(e.target.value))}>
        {kind.sizes.map((s, i) => <option key={s.label} value={i}>{s.label}{s.unsure ? ' (not sure)' : ''}</option>)}
      </select>
      <Button size="sm" disabled={disabled} onClick={() => onTrim({ w, h, preset })}>Change page size…</Button>
    </>
  )
}

/** What the printer's page says of the cover for so many pages: known only while ordering there. */
function CoverFields({ pages, chosen, disabled }: { pages: number; chosen: ChosenPrinter; disabled: boolean }) {
  const { book, apply } = useBook()
  const plan = coverPlan(book, chosen, pages)!, m = measureFor(book, pages)
  const field = (key: keyof typeof MEASURE_LIMITS, label: string, usual: number) => (
    <OptionalNumber key={key} label={label} value={m?.[key]} usual={usual} limits={MEASURE_LIMITS[key]} disabled={disabled}
      onValue={(v) => apply(setMeasure(pages, { [key]: v }), { mergeKey: `printer:${key}:${pages}` })} />
  )
  return (
    <fieldset disabled={disabled} className="tb-export__fieldset tb-printer__cover">
      <legend>Cover for {pages} pages</legend>
      <p className="tb-hint tb-export__note">Copy these from {chosen.printer.name}’s page once you have chosen size, paper and {pages} pages there. They count for this page size and page count: when either changes, you are asked again. The cover file is now {+plan.sheet.w.toFixed(1)} × {+plan.sheet.h.toFixed(1)} mm.</p>
      <div className="tb-export__margins">
        {field('spineMm', 'Spine width (mm)', plan.spineMm)}
        {field('coverW', 'Cover file width (mm), if it differs', plan.sheet.w)}
        {field('coverH', 'Cover file height (mm), if it differs', plan.sheet.h)}
      </div>
    </fieldset>
  )
}

/** A number that may be left empty: then the app's own, shown faintly, is used. */
function OptionalNumber({ label, value, usual, limits: [min, max], disabled, onValue }: { label: string; value: number | undefined; usual: number; limits: readonly [number, number]; disabled: boolean; onValue(v: number | undefined): void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const fits = (s: string) => s !== '' && Number(s) >= min && Number(s) <= max
  return (
    <label className="tb-export__margin">
      <span>{label}</span>
      <input className="tb-input tb-export__num" type="number" min={min} max={max} step={0.1} placeholder={String(+usual.toFixed(1))} value={draft ?? value ?? ''} disabled={disabled}
        onChange={(e) => {
          setDraft(e.target.value)
          if (e.target.value === '' && !e.target.validity.badInput) onValue(undefined)
          else if (fits(e.target.value)) onValue(Number(e.target.value))
        }}
        onBlur={() => setDraft(null)} />
    </label>
  )
}
