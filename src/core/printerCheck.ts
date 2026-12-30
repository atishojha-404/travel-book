// The book against the rules of the printer it names, before anything is made. What it says is about the rules the app knows:
// never that a printer will take the file.
import type { Book, ExportSettings } from './model'
import { isPanoramaHalf } from './layout/panorama'
import { pageMark } from './layout/pageNumbers'
import { coverPlan, printerCounts, printerPages } from './pdf/printerFiles'
import { coverForCopy, type ExportResult } from './pdf/plan'
import { volumePages } from './pdf/volumes'
import { issue, pageLabel, printCheck, type PrintIssue } from './printCheck'
import { sizeConfirmed, type ChosenPrinter } from './printerChoice'
import type { PrinterSize } from './printers'

export type FindingId = 'size' | 'size-own' | 'size-unsure' | 'size-rounded' | 'long' | 'short' | 'quality' | 'edge' | 'decor' | 'numbers' | 'fold' | 'crease' | 'spine' | 'cover-size'
export interface Finding {
  id: FindingId
  /** `against`: goes against a rule; `note`: worth knowing. */
  severity: 'against' | 'note'
  text: string
  /** The first place it is about, for "Show me". */
  show?: PrintIssue
  /** Every page it is about, and what is wrong there. */
  where?: { label: string; what: string; show?: PrintIssue }[]
}

const SIZE_TOLERANCE_MM = 0.15
/** Distances are the printer's own: only rounding is let pass. */
const ROUNDING_MM = 0.05
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const mm = (n: number) => +n.toFixed(1)

export const sizeAt = (book: Pick<Book, 'trim'>, { kind }: ChosenPrinter): PrinterSize | undefined =>
  kind.sizes.find((s) => Math.abs(s.w - book.trim.w) <= SIZE_TOLERANCE_MM && Math.abs(s.h - book.trim.h) <= SIZE_TOLERANCE_MM)

/** "Cover, page 3, page 8 and 4 more". */
function places(labels: string[]): string {
  const names = labels.map((l, i) => (i ? l.replace(/^(Page|Cover|Back)/, (w) => w.toLowerCase()) : l))
  const shown = names.slice(0, 4), more = names.length - shown.length
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0] ?? ''
}
const unique = (xs: string[]) => [...new Set(xs)]

/** The issues page by page: "“Words” (2), A photo". */
function byPage(issues: PrintIssue[]): NonNullable<Finding['where']> {
  const name = (i: PrintIssue) => /^([^]*) runs into the /.exec(i.message)?.[1] ?? 'A photo'
  return unique(issues.map((i) => i.label)).map((label) => {
    const here = issues.filter((i) => i.label === label), names = unique(here.map((i) => i.elId ?? i.key)).map((id) => name(here.find((i) => (i.elId ?? i.key) === id)!))
    const show = here.find((i) => i.pageId !== null)
    return { label, what: unique(names).map((n) => { const k = names.filter((x) => x === n).length; return k > 1 ? `${n} (${k})` : n }).join(', '), ...(show ? { show } : {}) }
  })
}

export function printerFindings(book: Book, s: Pick<ExportSettings, 'quality' | 'perPerson' | 'volumes'>, chosen: ChosenPrinter): Finding[] {
  if (!book.pages.length) return []
  const { printer, kind } = chosen, { name } = printer
  const out: Finding[] = []

  const size = sizeAt(book, chosen)
  const its = `${mm(book.trim.w)} × ${mm(book.trim.h)} mm`
  if (!size && sizeConfirmed(book)) out.push({ id: 'size-own', severity: 'note', text: `You said that ${its} is from ${name}’s own page. The app can’t check it.` })
  else if (!size) out.push({ id: 'size', severity: 'against', text: `The book’s pages are ${its}, which isn’t a size ${name} lists for this kind of book.` })
  else if (size.unsure) out.push({ id: 'size-unsure', severity: 'note', text: `${name}’s pages don’t clearly say that this kind of book comes in ${size.label}. Ask, or look when you order.` })
  if (printer.sizesRounded && size) out.push({ id: 'size-rounded', severity: 'note', text: `${name} lists its sizes rounded and shows the exact ones only when you order. This file’s pages are ${its}, plus bleed. If its page says otherwise, set that as a custom page size in Pick, and say here that it is from its page.` })

  const counts = printerCounts(book, chosen, s.volumes ?? 1)
  const whose = (i: number) => (counts.length > 1 ? `Volume ${i + 1}` : 'The file')
  counts.forEach((c, i) => {
    if (c.pages > kind.most) out.push({ id: 'long', severity: 'against', text: `${whose(i)} has ${c.pages} pages; ${name} takes up to ${kind.most}${kind.mostNote ? ` (${kind.mostNote})` : ''}.` })
    if (c.added) out.push({ id: 'short', severity: 'note', text: `${counts.length > 1 ? `Volume ${i + 1}` : 'The book'} is short for ${name}: ${plural(c.added, 'blank page')} ${c.added === 1 ? 'is' : 'are'} added at the end of the file, to make ${c.pages}. Add pages in Edit to use them.` })
  })

  if (s.quality === 'screen') out.push({ id: 'quality', severity: 'against', text: `Screen quality has photos at 150 dpi; ${name} asks for ${printer.covers === 'inside' ? '300' : 'at least 180'}.` })

  // The usual check, with this printer's distances and no slack. Its warnings about photos meant to run off the page are left out there.
  const near = printCheck(book, [], { copies: s.perPerson, distances: { safe: printer.safe, gutterSafe: kind.fold }, slackMm: ROUNDING_MM, decor: true })
    .filter((i) => i.check === 'edge' || (i.check === 'fold' && kind.fold > 0))
  const edges = `the edge${kind.fold > 0 ? ' or the fold' : ''}`
  const wrong = near.filter((i) => i.severity === 'warn'), decor = near.filter((i) => /^(Tape|A drawing) runs into the edge/.test(i.message))
  if (wrong.length) {
    const where = byPage(wrong)
    out.push({
      id: 'edge', severity: 'against', show: wrong.find((i) => i.pageId !== null), where,
      text: `Something is nearer than ${printer.safe} mm to ${edges} on ${plural(where.length, 'page')}: ${places(where.map((w) => w.label))}.`,
    })
  }
  if (decor.length) out.push({ id: 'decor', severity: 'note', text: `Tape or a drawing is nearer than ${printer.safe} mm to ${edges}, and may be cut or hidden there: ${places(unique(decor.map((i) => i.label)))}.` })

  // They are no elements, so the check above does not know them. They keep to the book's own safe margin. Only when one is
  // printed: they are left off photos, and where something lies there.
  const numbered = () => [null, ...(s.perPerson ? book.crew : [])]
    .some((m) => volumePages(book, printerPages(book, m), s.volumes ?? 1).some((v) => v.some((p, i) => pageMark(book, p, i))))
  if (book.pageNumbers && book.safe < printer.safe - ROUNDING_MM && numbered()) out.push({ id: 'numbers', severity: 'against', text: `The page numbers are ${mm(book.safe)} mm from the edge; ${name} asks for ${printer.safe} mm.` })

  if (kind.noSpreads) {
    const at = book.pages.flatMap((p, i) => {
      const half = p.elements.find((e) => isPanoramaHalf(e) && e.type === 'photo' && e.panorama?.half === 'left')
      return half ? [{ i, show: issue({ pageId: p.id, label: pageLabel(book, i) }, 'fold', 'warn', half.id, 'This photo goes across two pages') }] : []
    })
    const pairs = at.map(({ i }) => `${i + 1} and ${i + 2}`).join(', ')
    if (at.length) out.push({ id: 'fold', severity: 'against', show: at[0].show, text: `A picture goes across two pages, which ${name} says not to do in this kind of book: about ${kind.lost} mm of its middle is hidden at the fold. It is so on pages ${pairs}.` })
  }

  if (printer.cover) {
    const { crease } = printer.cover, W = book.trim.w
    const front = [book.pages[0], ...(s.perPerson ? book.crew.flatMap((m) => coverForCopy(book, m) ?? []) : [])], last = book.pages[book.pages.length - 1]
    const words = (p: Book['pages'][number] | undefined, hit: (x: number, w: number) => boolean) => p?.elements.find((e) => e.type === 'text' && e.text.trim() !== '' && hit(e.box.x, e.box.w))
    const onFront = front.map((p) => words(p, (x) => x < crease)).find(Boolean), onBack = last?.kind === 'back' ? words(last, (x, w) => x + w > W - crease) : undefined
    const at = [...(onFront ? ['Cover'] : []), ...(onBack ? ['Back cover'] : [])]
    if (at.length) out.push({ id: 'crease', severity: 'note', text: `The box of some words comes nearer than ${crease} mm to the spine, where the cover creases: ${places(at)}.` })

    for (const pages of unique(counts.map((c) => String(c.pages))).map(Number)) {
      const plan = coverPlan(book, chosen, pages)!
      if (!plan.typed) out.push({ id: 'spine', severity: 'against', text: `The spine for ${pages} pages is only a guess (${mm(plan.spineMm)} mm). ${name} shows the right width when you order: type it below.` })
      if (plan.misfit) out.push({ id: 'cover-size', severity: 'against', text: `The cover size typed for ${pages} pages can’t be right for this book, so it isn’t used.` })
    }
  }
  return out
}

/** The files that came out bigger than the printer takes. */
export const tooBig = (files: ExportResult['files'], { printer }: ChosenPrinter): string[] =>
  (printer.most ? files.filter((f) => f.size > (f.name.endsWith(' cover.pdf') ? printer.most!.cover : printer.most!.inside) * 1e6).map((f) => f.name) : [])
