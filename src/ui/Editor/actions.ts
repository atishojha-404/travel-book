// What the editor can do and what its bars show, shared by the laptop's toolbar and the bars of phones and tablets.
import type { Page, PieceKind } from '../../core/model'
import { SERVES } from '../../core/pageOrder'
import type { SpecialKind } from '../../core/layout/specialPages'
import type { SaveState } from '../useBook'
import type { MenuItem } from './MenuButton'
import type { Show } from './paging'

export interface EditorActions {
  /** To the next (1) or previous (-1) page or spread. */
  go(dir: 1 | -1): void
  addText(): void
  addStamp(): void
  addTape(): void
  addPiece(kind: PieceKind): void
  /** The openers get the focus back when what they open closes. */
  addPhoto(opener: HTMLElement): void
  addQr(opener: HTMLElement): void
  /** A writing prompt by its words, 'more' for the list of all of them, or 'paste' for pasting in a diary. */
  write(key: string, opener: HTMLElement | null): void
  toggleDraw(): void
  stopDrawing(): void
  addPage(): void
  addSpecial(kind: SpecialKind): void
  askDeletePage(): void
  bookStyle(opener: HTMLElement): void
  /** Opens the view of all pages. */
  allPages(opener: HTMLElement): void
  setGuides(on: boolean): void
  setLineUp(on: boolean): void
  setPrintPreview(on: boolean): void
  setShow(show: Show): void
  /** Loads the fonts travel pieces are drawn with, before one is added. */
  preparePieces(): void
}

export interface EditorView {
  /** "Pages 2–3", or "Page 3 of 24" where one is shown alone. */
  label: string
  /** Which spread of how many; null where one page is shown. */
  place: [number, number] | null
  canGoBack: boolean
  canGoOn: boolean
  /** The page that new things go on and that Delete page is about. */
  target: Page | null
  targetNo: number
  /** The target page has to stay in the book. */
  fixed: boolean
  /** The target page's day; undefined where there is none to write about. */
  day: number | undefined
  drawing: boolean
  guides: boolean
  /** Things catch on each other while they are dragged. */
  lineUp: boolean
  printPreview: boolean
  show: Show
  saveState: SaveState
  writeItems: MenuItem<string>[]
  /** Why the Write menu has no prompts here; null where it has some, or where its item says it. */
  noPrompts: string | null
  pieceItems: MenuItem<PieceKind>[]
  specialItems: MenuItem<SpecialKind>[]
}

export const deleteHint = ({ fixed, target, targetNo }: EditorView): string => !fixed ? `Delete page ${targetNo} (click a page to choose it)` : target?.kind === 'notes'
  ? 'Blank notes pages at the end keep the book a multiple of 4 pages' : target?.kind === 'content' ? SERVES : 'The cover, crew, dedication and back pages stay in the book'
