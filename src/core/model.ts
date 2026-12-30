import type { LangId, Said } from './lang'
import type { PaperPatch } from './ops'
import { PAGE_PRESETS } from './units'

export type Mm = number
export interface Box { x: Mm; y: Mm; w: Mm; h: Mm }
export type PageKind = 'cover' | 'crew' | 'dedication' | 'content' | 'notes' | 'back'
export interface PhotoRef {
  id: string; relPath: string; size: number
  takenAt: string | null // ISO local time
  /** The nearest named place to where it was taken, from the offline place list; absent when unknown. */
  place?: string
  /** The day (YYYY-MM-DD) the owner put a photo without a date on, or null where they took away the one in its file name. */
  setDay?: string | null
  /** The person kept or skipped it: whether it is in `picks` is their choice, and nothing but they change it. */
  decided?: true
  /** It was in `picks` when the first choice was noted, in a book from before that was done: it may be the person's or the app's. */
  unsure?: true
}
/** How many photos to choose may be aimed at. */
export const MIN_GOAL = 10
export const MAX_GOAL = 500
/** Going through the photos one by one, once begun: how many are wanted, and the goal that was reached and gone on from. */
export interface Choosing { goal: number; passed?: number }
export const PLACE_MAX_CHARS = 200
export type FontId = 'caveat' | 'kalam' | 'special-elite' | 'patrick-hand' | 'shadows' | 'amatic' | 'playfair' | 'nunito'
export type TextRole =
  | 'title' | 'dates' | 'day-heading' | 'crew-name' | 'crew-nickname'
  | 'dedication-name' | 'dedication-note' | 'dedication-signature' | 'body' | 'copy-name'
  | 'back-blurb' | 'back-line' | 'day-line' | 'chapter-title' | 'chapter-dates' | 'friends-heading' | 'friend-note'
  | 'prompt' | 'prompt-answer'
export type FrameId = 'none' | 'polaroid' | 'border' | 'rounded' | 'round' | 'film'
export const FRAMES: readonly FrameId[] = ['none', 'polaroid', 'border', 'rounded', 'round', 'film']
export type FilterId = 'bw' | 'sepia' | 'faded' | 'warm' | 'cool' | 'vivid'
export const FILTER_IDS: readonly FilterId[] = ['bw', 'sepia', 'faded', 'warm', 'cool', 'vivid']
/** A doodle's role only marks what made it; 'day-map' and 'chapter-map' are plain doodles in the editor. */
export type DoodleRole = 'back-barcode' | 'day-map' | 'chapter-map'
/** 'cover-extra': a collage's photos after the first; 'back-hero': a photo the back cover's own design places. */
export type PhotoRole = 'crew-face' | 'cover-hero' | 'cover-extra' | 'back-photo' | 'back-hero'
export type PieceKind = 'ticket' | 'boarding' | 'postcard' | 'tag' | 'day'
export const PIECE_KINDS: readonly PieceKind[] = ['ticket', 'boarding', 'postcard', 'tag', 'day']
/** One line of a doodle: colour, width as a fraction of max(box.w, box.h), points x0,y0,x1,y1… as fractions of the box. */
export interface Stroke { color: string /* #rrggbb */; width: number; pts: number[] }
export type Element =
  | { id: string; type: 'photo'; box: Box; rotation: number; photoId: string; crop: Box /* 0..1 fractions */; frame: FrameId; filter?: FilterId; brighten?: true; caption?: string; /** What the app wrote as the caption, so a language change can rewrite it. */ captionSaid?: Said; role?: PhotoRole; panorama?: { id: string; half: 'left' | 'right' }; /** On the cover photo: the id of the app's tape on it, once the order of things no longer tells. */ tapeId?: string }
  | { id: string; type: 'text'; box: Box; rotation: number; text: string; font: FontId; sizePt: number; color: string; align: 'left' | 'center' | 'right'; /** The look of the whole box (see textLook.ts). `justify`, both edges even, only goes with `align: 'left'`: an older copy of the app drops a text whose `align` it does not know. */ bold?: true; italic?: true; justify?: true; role?: TextRole; /** Id of the crew member whose note this is; removed when the owner edits the text. */ noteBy?: string; /** Joins a writing prompt to its answer, so they move and are removed together. */ block?: string; /** What the app wrote, so a language change can rewrite it. */ said?: Said; /** Which part of the back cover this line is, once neither its record nor its words say so. */ part?: BackPart; /** On a paper label, on one line: only on a cover an export or a preview makes, never saved. */ label?: true }
  | { id: string; type: 'sticker'; box: Box; rotation: number; stickerId: string /* 'tw:1f3d4' or 'user:<id>' */ }
  | { id: string; type: 'tape'; box: Box; rotation: number; color: string }
  | { id: string; type: 'stamp'; box: Box; rotation: number; lines: string[]; color: string; /** What the app wrote (the lines joined by '\n'). */ said?: Said }
  | { id: string; type: 'piece'; box: Box; rotation: number; kind: PieceKind; fields: Record<string, string>; color: string; /** What the app wrote in a field, by field key. */ fieldsSaid?: Record<string, Said> }
  | { id: string; type: 'qr'; box: Box; rotation: number; url: string; caption?: string; /** What the app wrote as the caption. */ captionSaid?: Said }
  | { id: string; type: 'doodle'; box: Box; rotation: number; strokes: Stroke[]; role?: DoodleRole }
export type PieceEl = Extract<Element, { type: 'piece' }>
export type QrEl = Extract<Element, { type: 'qr' }>
export type DoodleEl = Extract<Element, { type: 'doodle' }>
export type PaperKind = 'lined' | 'dotted' | 'grid' | 'plain' | 'kraft' | 'cloth' | 'watercolour' | 'map' | 'photo'
export type IllustrationId = 'mountains' | 'beach' | 'city' | 'forest' | 'desert' | 'snow'
export type CoverDesign = 'kraft' | 'cloth' | 'photo' | 'illustrated' | 'plain' | 'split' | 'framed' | 'window' | 'collage' | 'pattern'
export type PatternId = 'contours' | 'stripes' | 'dots'
export const PATTERN_IDS: readonly PatternId[] = ['contours', 'stripes', 'dots']
/** Where on the front the title and dates go. */
export type TitlePlace = 'top' | 'middle' | 'bottom'
export const TITLE_PLACES: readonly TitlePlace[] = ['top', 'middle', 'bottom']
/** What the app puts on the back cover, each with a tick box. */
export type BackPart = 'blurb' | 'photos' | 'facts' | 'barcode' | 'until' | 'made'
export const BACK_PARTS: readonly BackPart[] = ['blurb', 'photos', 'facts', 'barcode', 'until', 'made']
/** The parts of the back cover that are words. */
export type BackLine = 'blurb' | 'facts' | 'until' | 'made'
export const BACK_LINES: readonly BackLine[] = ['blurb', 'facts', 'until', 'made']
/** How a cover photo was cropped and coloured, and its caption, remembered while no design shows it. */
export interface PhotoLook { crop: Box; filter?: FilterId; brighten?: true; caption?: string; captionSaid?: Said }
/** The most photo looks a cover remembers: the latest ones. */
export const MAX_PHOTO_LOOKS = 200
/** The page size and bleed (mm) something was laid out for, which the book may have changed since. */
export interface LaidPage { w: Mm; h: Mm; bleed: Mm }
/** The same with the safe margins, which the back cover's parts keep to. */
export interface BackPage extends LaidPage { safe: Mm; gutterSafe: Mm }
/** What a cover looks like. Colours are '#rrggbb'. */
export interface CoverChoice {
  design: CoverDesign; illustration?: IllustrationId
  /** The cloth design's colour; `color` is the colour designs'. */
  clothColor?: string; color?: string
  pattern?: PatternId
  /** Absent: the design's usual place. */
  titleAt?: TitlePlace
  /** Those of the photos the owner picked; absent while the app picks them all. */
  photoIds?: string[]
  /** What each photo slot had when the app last placed them, the cover photo's first, also those the design now does not show. A photo on the page that differs is one the owner swapped in. */
  placedIds?: string[]
  /** The page a collage was laid out for, and with how many photos. */
  placedOn?: LaidPage & { count?: 2 | 3 | 4 }
  /** How many photos a collage has. */
  photoCount?: 2 | 3 | 4
  /** The cover photo, remembered while the design shows none. */
  keptPhotoId?: string
  /** By photo id. */
  photoLooks?: Record<string, PhotoLook>
  /** The sizes (pt, in Diary's fonts) the app shrank the title and the dates to, by which it knows them as its own once they are worded anew. */
  fitted?: { title?: number; dates?: number }
  /** The page the title and the dates were laid out for, noted once the book's page changes. */
  wordsOn?: BackPage
  /** The app took its corner stickers away, so it may put them back. */
  stickersOff?: true
  /** What the person put between the photos, while the design shows none. */
  between?: StackNote[]
}
/** A thing of the person's, and on how many of the app's it lay. */
export interface StackNote { id: string; on: number }
/** The back cover's own choice; without a `design` it follows the front. */
export type BackChoice = Partial<Omit<CoverChoice, 'titleAt' | 'stickersOff' | 'fitted' | 'wordsOn' | 'between'>> & {
  /** The parts the owner unticked. */
  off?: BackPart[]
  /** The owner has the small photos on a design that shows a photo of its own, where they start unticked. */
  strip?: true
  /** The parts the app left out for the design's sake, so it may put them back with another. */
  taken?: BackPart[]
  /** The small photos and their tapes as the owner left them, while the design has no room for them or shows them in a row. */
  keptStrip?: Element[]
  /** The page `keptStrip` was arranged on. */
  keptOn?: BackPage
  /** The page the parts were laid out for. */
  laidOn?: BackPage
  /** The pages of the parts ticked since, when the page had changed, and of a year that was there before its bars were ticked. */
  partsOn?: Partial<Record<BackPart | 'year', BackPage>>
  /** Where the app last put a line that no longer says the app's words, by which it knows the place and size (pt, in Diary's fonts) as its own. */
  laid?: Partial<Record<BackLine, { box: Box; pt: number }>>
}
export type StyleId = 'diary' | 'minimal' | 'vintage' | 'scrapbook'
export interface Page {
  id: string; kind: PageKind; background: PaperKind; elements: Element[]; day?: number
  /** Set on a blank page the app added to keep a panorama pair on one spread, until the person uses it (see `markUsed`); only these are dropped when empty. */
  filler?: true
  paperColor?: string /* #rrggbb */; bgPhotoId?: string; bgFade?: number /* 0..1 */; illustration?: IllustrationId; /** A pattern cover's pattern. */ pattern?: PatternId
}
export interface CrewMember { id: string; name: string; nickname?: string; facePhotoId?: string; faceCrop?: Box; note?: string; coverPhotoId?: string }
/** The page kinds whose paper a look carries. */
export type LookKind = 'content' | 'notes' | 'crew' | 'dedication'
export const LOOK_KINDS: readonly LookKind[] = ['content', 'notes', 'crew', 'dedication']
/**
 * The page look a book keeps for (re)building: papers per kind (never a photo background), and a frame and filter
 * for the day photos. A missing frame or filter leaves photos as built; `filter: null` means no filter.
 */
export interface PageLook { papers?: Partial<Record<LookKind, PaperPatch>>; frame?: FrameId; filter?: FilterId | null }
/** Print-shop cover settings; a missing spine/wrap/page limit means "work it out / use the default". */
export interface PrintShop { binding: 'softcover' | 'hardcover'; spineMm?: Mm; wrapMm?: Mm; maxPages?: number }
export const HOME_PAPERS = ['A4', 'Letter', 'A3', 'Tabloid'] as const
/** How the backs get printed: both sides over the short or the long edge, or one side at a time, turning the stack by hand. */
export const HOME_TURNS = ['short', 'long', 'hand'] as const
/** The booklet to print at home; what is missing means "work it out / use the default". */
export interface HomePrint { paper?: (typeof HOME_PAPERS)[number]; turn?: (typeof HOME_TURNS)[number]; /** By hand: the stack goes back in as it lies, not turned over, so the last sheet's back comes first. */ stackAsItLies?: true }
/** What a printer's page says for a book of `pages` pages of `w` × `h` mm: the spine, and the whole cover file where it is given. */
export interface CoverMeasure { pages: number; w: Mm; h: Mm; spineMm?: Mm; coverW?: Mm; coverH?: Mm }
/**
 * Who prints the book (see printers.ts): `kind` of book there, and the number of the rules it was chosen by. `size`: the person
 * said that this page size, which the app's rules don't list, is from the printer's own page.
 */
export interface BookPrinter { id: string; kind?: string; rules?: number; size?: { w: Mm; h: Mm }; measures?: CoverMeasure[] }
/** The photos below a folder of the trip are this person's. `path` ends in one '/', such as `Ravi/` (see ./whose). */
export interface PersonFolder { path: string; name: string }
export interface Book {
  version: 1; title: string; author: string; dateRange: [string, string] | null
  theme: StyleId; cover?: CoverChoice; backCover?: BackChoice; trim: { w: Mm; h: Mm; preset: string }; bleed: Mm; safe: Mm; gutterSafe: Mm
  copyNameOnCover?: boolean
  printShop?: PrintShop
  homePrint?: HomePrint
  /** Absent: a printer the app has no rules for ("Another printer"). */
  printer?: BookPrinter
  pageLook?: PageLook
  /** The book language; absent means English. */
  lang?: Exclude<LangId, 'en'>
  /** Set by a build: the book's app-written words record what they said (see the book-language design). */
  langReady?: true
  /** The maps keep the start and end of the trip near the first photo; absent leaves home off them. */
  keepHome?: true
  /** Each page shows its number in its bottom outside corner. */
  pageNumbers?: true
  choosing?: Choosing
  /** Whose photos are below which folder; absent when nobody is named. */
  folders?: PersonFolder[]
  photos: PhotoRef[]; picks: string[]; crew: CrewMember[]; pages: Page[]
  cameraOffsetsMin: Record<string, number>; userStickers: { id: string; relPath: string }[]
}
export interface ExportSettings { quality: 'print' | 'screen'; coverMode: 'same-pdf' | 'separate'; perPerson: boolean; includePlainCopy: boolean; volumes?: number }

/** The page once the person has changed its contents or paper: no longer the app's own blank page, so never dropped. */
export function markUsed(p: Page): Page {
  if (!p.filler) return p
  const { filler: _drop, ...rest } = p
  void _drop
  return rest
}

export const uid = (): string => crypto.randomUUID()

export function newBook(title: string, author: string): Book {
  const { w, h } = PAGE_PRESETS['8in']
  return {
    version: 1, title, author, dateRange: null,
    theme: 'diary', trim: { w, h, preset: '8in' }, bleed: 3, safe: 5, gutterSafe: 15,
    photos: [], picks: [], crew: [], pages: [],
    cameraOffsetsMin: {}, userStickers: [],
  }
}
