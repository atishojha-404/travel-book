// Chapters: runs of two or more book days on consecutive calendar dates in the same place, and the opener page that
// introduces one. Pure and offline; only page mm reach the elements.
import { MONTHS } from '../dates'
import type { Book, Box, Page } from '../model'
import { placeFor } from '../placeText'
import { currentCover, roleDefault } from '../styles'
import { text, generatedPage } from './diary'
import { chapterMap } from './dayRoute'
import type { RoutePoint } from './routeMap'
import { fitWidth } from './specialCommon'

export interface Chapter { place: string; days: number[]; first: string; last: string }

const DAY_MS = 86_400_000
/** Whole days since the epoch of an ISO date, read in UTC so a clock change never shifts it. */
const dayNumber = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}

/**
 * The maximal runs of book days on consecutive calendar dates with the same non-null place, of two or more days.
 * None when a single chapter covers every book day (an opener would only repeat the book).
 */
export function findChapters(days: { day: number; date: string; place: string | null }[]): Chapter[] {
  const chapters: Chapter[] = []
  let run: typeof days = []
  const close = () => {
    if (run.length >= 2) {
      chapters.push({ place: run[0].place as string, days: run.map((r) => r.day), first: run[0].date, last: run[run.length - 1].date })
    }
    run = []
  }
  for (const d of days) {
    const prev = run[run.length - 1]
    if (prev && d.place !== null && d.place === prev.place && dayNumber(d.date) === dayNumber(prev.date) + 1) run.push(d)
    else { close(); if (d.place !== null) run = [d] }
  }
  close()
  return chapters.length === 1 && chapters[0].days.length === days.length ? [] : chapters
}

const parts = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return { y, m: m - 1, d } }

/** '3–5 Nov · 3 days', '30 Oct – 2 Nov · 4 days' or '30 Dec 2026 – 2 Jan 2027 · 4 days'. */
export function chapterDates(first: string, last: string, count: number): string {
  const a = parts(first), b = parts(last)
  const range = a.y !== b.y
    ? `${a.d} ${MONTHS[a.m]} ${a.y} – ${b.d} ${MONTHS[b.m]} ${b.y}`
    : a.m !== b.m
      ? `${a.d} ${MONTHS[a.m]} – ${b.d} ${MONTHS[b.m]}`
      : `${a.d}–${b.d} ${MONTHS[a.m]}`
  return `${range} · ${count} days`
}

const TITLE_MAX_PT = 36
const TITLE_EM = 0.55
const DATES_PT = 12
const TITLE_H = 18
const DATES_H = 8
const GAP_MM = 4
const MAP_INSET_MM = 20
const MIN_MAP_MM = 20

/**
 * The opener page of a chapter: its place large and centred, its dates under it and, when the route is usable and
 * has points on the chapter's days, a square map of the chapter; the group is centred vertically in `safe`.
 */
export function chapterOpener(book: Book, chapter: Chapter, safe: Box, route: RoutePoint[], usable: boolean): Page {
  const { font } = roleDefault(book.theme, currentCover(book), 'chapter-title', 'inside')
  const place = placeFor(chapter.place, font)
  const textsH = TITLE_H + GAP_MM + DATES_H
  const side = Math.max(0, Math.min(Math.min(safe.w, safe.h) - MAP_INSET_MM, safe.h - textsH - GAP_MM))
  // The map is drawn only when it is at least as big as a day map. It is built once, at the box it would have
  // below the texts; if there is none (unusable route, no points, too small) the texts alone are centred.
  const mapTop = safe.y + (safe.h - (textsH + GAP_MM + side)) / 2 + textsH + GAP_MM
  const mapEl = side >= MIN_MAP_MM ? chapterMap(route, chapter.days, { x: safe.x + (safe.w - side) / 2, y: mapTop, w: side, h: side }, usable) : null
  const top = mapEl ? mapTop - textsH - GAP_MM : safe.y + (safe.h - textsH) / 2
  const els: Page['elements'] = [
    text(book, { x: safe.x, y: top, w: safe.w, h: TITLE_H }, place, 'chapter-title', Math.min(TITLE_MAX_PT, fitWidth(place, safe.w, TITLE_EM))),
    text(book, { x: safe.x, y: top + TITLE_H + GAP_MM, w: safe.w, h: DATES_H }, chapterDates(chapter.first, chapter.last, chapter.days.length), 'chapter-dates', DATES_PT),
  ]
  if (mapEl) els.push(mapEl)
  return generatedPage(book, 'content', els, chapter.days[0])
}
