// Ties the book to the page: as far as the reader has scrolled, so far it has turned. The browser scrolls as always;
// nothing here moves the page.
import { useEffect, type RefObject } from 'react'
import { arrangementFor } from '../arrangement'
import type { BookHandle } from './Book3D'

/** Where the book stands (see turning.ts) when `centre` is in the middle of what is seen: step k at the middle of part k. */
export function bookAt(centre: number, middles: readonly number[]): number {
  const next = middles.findIndex((m) => centre < m)
  if (next === 0 || !middles.length || Number.isNaN(centre)) return 0
  if (next < 0) return middles.length - 1
  return next - 1 + (centre - middles[next - 1]) / (middles[next] - middles[next - 1])
}

/** The other way: the middle of what is seen for a place of the book. */
export function placeAt(at: number, middles: readonly number[]): number {
  const i = Math.max(0, Math.min(middles.length - 2, Math.floor(at)))
  return middles[i] + (middles[i + 1] - middles[i]) * (at - i)
}

/** The height of a book that stays above the words; the same as in landing.css. */
const stageHeight = (w: number, h: number) => Math.min(h * 0.46, w * 0.72)
/** Whether a book that stays above the words would leave them too little room to be read, for their size. */
export const coversWords = ({ w, h, header, rem }: { w: number; h: number; header: number; rem: number }): boolean =>
  h - header - stageHeight(w, h) < 15 * rem

/**
 * beside: the book stays beside the words, which pass by it. above: it stays above them. apart: there is no room for
 * either, so each step has a book of its own above its words, which passes with them.
 */
export type Layout = 'beside' | 'above' | 'apart'
/** Beside a book the words need a window as wide as this, however low it is: much enlarged, every window is a low one. */
const BESIDE_W = 560
export function layoutOf(at: { w: number; h: number; header: number; rem: number }): Layout {
  const { size, sideways } = arrangementFor(at.w, at.h)
  if (size !== 'small' || (sideways && at.w >= BESIDE_W)) return 'beside'
  return coversWords(at) ? 'apart' : 'above'
}

/** How long after the window took another width its parts may still be finding their places. */
const SETTLE_MS = 500
/** Turns `book` with the scrolling. `page` holds the parts (data-part), and the stage and header that cover some of the window. */
export function useBookScroll(book: RefObject<BookHandle | null>, page: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const root = page.current
    if (!on || !root) return
    let middles: number[] = [], covered = 0, waiting = 0
    // Where the reader is. A turned phone has them at another step with the same scrolling, so they are put back.
    let place = 0, width = document.documentElement.clientWidth, turnedAt = -Infinity
    const half = () => (covered + document.documentElement.clientHeight) / 2
    const turn = () => {
      waiting = 0
      const at = bookAt(window.scrollY + half(), middles)
      if (performance.now() - turnedAt > SETTLE_MS) place = at
      book.current?.set(at)
    }
    const later = () => { waiting ||= requestAnimationFrame(turn) }
    const measure = () => {
      middles = Array.from(root.querySelectorAll('[data-part]')).map((p) => { const r = p.getBoundingClientRect(); return r.top + window.scrollY + r.height / 2 })
      const header = root.querySelector('header')!.offsetHeight, now = document.documentElement.clientWidth, stage = root.querySelector<HTMLElement>('.tb-land__stage')
      // Beside the words the book covers nothing of them.
      const above = stage && stage.offsetWidth > root.offsetWidth * 0.8
      covered = header + (above ? stage.offsetHeight : 0)
      if (now !== width) { width = now; turnedAt = performance.now() }
      if (performance.now() - turnedAt <= SETTLE_MS && place > 0) window.scrollTo(0, placeAt(place, middles) - half())
      later()
    }
    const sizes = new ResizeObserver(measure)
    sizes.observe(root)
    sizes.observe(root.querySelector('header')!)
    root.querySelectorAll('[data-part]').forEach((p) => sizes.observe(p))
    measure()
    window.addEventListener('scroll', later, { passive: true })
    window.addEventListener('resize', measure)
    return () => { sizes.disconnect(); cancelAnimationFrame(waiting); window.removeEventListener('scroll', later); window.removeEventListener('resize', measure) }
  }, [book, page, on])
}

const MOST = 6 // degrees
/** The book leans a little to the mouse. Not for a finger, which has no place while it does not touch. */
export function useLean(book: RefObject<BookHandle | null>, on: boolean): void {
  useEffect(() => {
    if (!on || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return
    let waiting = 0, x = 0, y = 0
    const lean = () => { waiting = 0; book.current?.lean(x, y) }
    const to = (nx: number, ny: number) => { x = nx; y = ny; waiting ||= requestAnimationFrame(lean) }
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse') to((0.5 - e.clientY / window.innerHeight) * 2 * MOST, (e.clientX / window.innerWidth - 0.5) * 2 * MOST) }
    const rest = () => to(0, 0)
    window.addEventListener('pointermove', move, { passive: true })
    document.documentElement.addEventListener('pointerleave', rest)
    return () => { cancelAnimationFrame(waiting); window.removeEventListener('pointermove', move); document.documentElement.removeEventListener('pointerleave', rest) }
  }, [book, on])
}
