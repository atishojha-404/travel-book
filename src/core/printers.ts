// Who can print the book, and what each printer asks for: the only place with their rules. Each was read on the printer's
// own public pages on the day in `checked`. To change a rule: read the page again, set `checked`, raise `rules` and say in
// `changed` what is different, so that books made for the old rules say so on screen (a test holds a fingerprint of each).
import type { Mm } from './model'

export interface PrinterSize {
  w: Mm; h: Mm; label: string
  /** The page doesn't clearly say that this kind of book comes in it. */
  unsure?: true
}
export interface PrinterKind {
  id: string; label: string
  /** The fewest and the most pages of the file with the pages in it, as the printer counts them. */
  least: number; most: number
  /** What else its pages say about the most. */
  mostNote?: string
  sizes: PrinterSize[]
  /** Clear of the fold (mm), and how much of a picture is lost there. */
  fold: Mm; lost: Mm
  /** The printer says not to put one picture across two pages. */
  noSpreads?: true
}
export interface Printer {
  id: string; name: string
  rules: number; changed?: string; checked: string
  links: { label: string; url: string }[]
  /** One file with the front cover first and the back cover last, or a file with the pages and one with the cover. */
  covers: 'inside' | 'separate'
  /** Added around a page (mm); `foldBleed`: at the fold too. */
  bleed: Mm; foldBleed: boolean
  /** Clear of the page's edges (mm). */
  safe: Mm
  /** The page count is a multiple of it. */
  step: 2 | 4
  /** The separate cover: around the sheet, and how far from the spine it creases (mm). */
  cover?: { bleed: Mm; crease: Mm }
  /** Sizes are given rounded; the exact ones, and the spine, are only shown while ordering. */
  sizesRounded?: true
  /** The biggest files taken (MB); `note`: what another of its pages says. */
  most?: { inside: number; cover: number; note?: string }
  /** What the app can't meet or could not find out, in words. */
  cannot: string[]
  kinds: [PrinterKind, ...PrinterKind[]]
}

const A4: PrinterSize = { w: 210, h: 297, label: 'A4 portrait' }
const A4_WIDE: PrinterSize = { w: 297, h: 210, label: 'A4 landscape' }
const A5: PrinterSize = { w: 148, h: 210, label: 'A5 portrait' }
const A5_WIDE: PrinterSize = { w: 210, h: 148, label: 'A5 landscape', unsure: true }
const SQUARE_21: PrinterSize = { w: 210, h: 210, label: '21 cm square' }

const WHITEWALL_SIZES: PrinterSize[] = [
  { w: 205, h: 270, label: '20.5 × 27 cm portrait' }, { w: 270, h: 205, label: '27 × 20.5 cm landscape' },
  { w: 205, h: 205, label: '20.5 cm square' }, { w: 290, h: 290, label: '29 cm square' },
  { w: 270, h: 356, label: '27 × 35.6 cm portrait' }, { w: 382, h: 290, label: '38.2 × 29 cm landscape' },
]

export const PRINTERS: readonly Printer[] = [
  {
    id: 'prodigi', name: 'Prodigi', rules: 1, checked: '2026-12-24',
    links: [
      { label: 'its guide to photo book files (order, margins, fold, colours)', url: 'https://www.prodigi.com/blog/photo-books-technical-guide/' },
      { label: 'softcover (pages, sizes)', url: 'https://www.prodigi.com/products/books-and-magazines/softcover-photo-book/' },
      { label: 'hardcover (pages, sizes)', url: 'https://www.prodigi.com/products/books-and-magazines/hardcover-photo-book/' },
      { label: 'layflat (pages, sizes)', url: 'https://www.prodigi.com/products/books-and-magazines/layflat-photo-book/' },
    ],
    covers: 'inside', bleed: 0, foldBleed: false, safe: 10, step: 2,
    cannot: [
      'Its guide says to export as PDF/X-4, without see-through parts. This app makes an ordinary PDF, where tape and some stickers are see-through.',
      'The words on the spine are not in the file: Prodigi asks for them when you order.',
      'Its guide and its shop pages list different sizes. The ones here are from the shop pages.',
    ],
    kinds: [
      { id: 'softcover', label: 'Softcover', least: 20, most: 300, fold: 10, lost: 6, noSpreads: true, sizes: [A4, A4_WIDE, A5, A5_WIDE, { ...SQUARE_21, unsure: true }] },
      { id: 'hardcover', label: 'Hardcover', least: 24, most: 300, mostNote: 'up to 500 on 150 g gloss paper', fold: 10, lost: 6, noSpreads: true, sizes: [A4, A4_WIDE, A5, A5_WIDE, SQUARE_21] },
      { id: 'layflat', label: 'Layflat', least: 18, most: 122, fold: 0, lost: 0, sizes: [{ ...A4, unsure: true }, A4_WIDE, SQUARE_21, { w: 297, h: 297, label: '29.7 cm square' }] },
    ],
  },
  {
    id: 'whitewall', name: 'WhiteWall', rules: 1, checked: '2026-12-24',
    links: [
      { label: 'its photo books (pages, sizes)', url: 'https://www.whitewall.com/us/coffee-table-book' },
      { label: 'sending a PDF (spine, crease, 1.5 GB)', url: 'https://www.whitewall.com/us/coffee-table-book/pdf-upload' },
      { label: 'bleed and margins', url: 'https://www.whitewall.com/us/howto/upload-pdf-affinity-publisher' },
      { label: 'help article 03 (cover and page measurements)', url: 'https://service.whitewall.com/hc/en-us/articles/4411250911377-03-Setting-the-correct-dimensions-for-cover-and-content-pages' },
      { label: 'help article 05 (1 GB, 180 to 300 dpi)', url: 'https://service.whitewall.com/hc/en-us/articles/4411222658321-05-PDF-file-requirements-and-export-instructions' },
    ],
    covers: 'separate', bleed: 3, foldBleed: false, safe: 5, step: 4, cover: { bleed: 10, crease: 12 }, sizesRounded: true,
    most: { inside: 1000, cover: 250, note: 'Another of its pages says 1.5 GB for the pages; the app goes by the smaller.' },
    cannot: [
      'Its pages don’t say whether the first page lies on the right. The file begins with a right-hand page: look at the preview when you order.',
    ],
    kinds: [
      { id: 'inkjet', label: 'Hardcover, inkjet paper', least: 28, most: 200, fold: 0, lost: 0, sizes: WHITEWALL_SIZES },
      { id: 'photo', label: 'Hardcover, photo paper (lies flat)', least: 28, most: 112, fold: 0, lost: 0, sizes: WHITEWALL_SIZES },
    ],
  },
]

/** Printers people may look for, whose files this app can't make. */
export const NOT_OFFERED: readonly { name: string; why: string; url: string; checked: string }[] = [
  { name: 'Blurb', why: 'asks for a PDF/X-3 in the printing inks (CMYK); this app makes RGB files', url: 'https://www.blurb.com/pdf-to-book', checked: '2026-12-24' },
  { name: 'CEWE', why: 'asks for the old PDF 1.3, made with its own preset; this app makes a newer kind', url: 'https://www.cewe.co.uk/pdf-to-book-user-guide.html', checked: '2026-12-24' },
]

/** What a printer's file asks for, in short lines. */
export function asksOf(p: Printer, k: PrinterKind): string[] {
  const inside = p.covers === 'inside'
  return [
    inside ? 'One PDF, with the front cover first and the back cover last. The insides of the covers can’t be printed, so the app puts a blank page after the front cover and one before the back cover: pages that face each other still do.'
      : 'Two PDFs: the pages, and the cover as one sheet with back, spine and front. The app leaves the first and the last page blank.',
    p.bleed === 0 ? 'Pages of exactly the book’s size, without bleed or cut marks.'
      : `${p.bleed} mm of bleed at the top, bottom and outside${p.foldBleed ? '' : ', none at the fold'}${p.cover ? `; ${p.cover.bleed} mm around the cover` : ''}. No cut marks.`,
    `${k.least} to ${k.most} pages${k.mostNote ? ` (${k.mostNote})` : ''}, ${p.step === 2 ? 'an even number' : 'in steps of 4'}${inside ? ', covers and blanks included' : ', not counting the cover'}.`,
    `Words and faces at least ${p.safe} mm from the edges.${k.lost ? ` About ${k.lost} mm is lost at the fold.` : ''}${p.cover ? ` On the cover, ${p.cover.crease} mm from the spine, where it creases.` : ''}`,
    ...(k.noSpreads ? ['No picture across two pages.'] : []),
    `Colours in ${inside ? 'RGB' : 'sRGB'}, photos at ${inside ? '300 dpi' : '180 to 300 dpi'}.`,
    ...(p.most ? [`Files up to ${p.most.inside >= 1000 ? `${p.most.inside / 1000} GB` : `${p.most.inside} MB`} for the pages and ${p.most.cover} MB for the cover.${p.most.note ? ` (${p.most.note})` : ''}`] : []),
  ]
}
