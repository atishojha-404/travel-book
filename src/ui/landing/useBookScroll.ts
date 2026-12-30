// Ties the book to the page: as far as the reader has scrolled, so far it has turned. The browser scrolls as always;
// nothing here moves the page.
import { useEffect, type RefObject } from 'react'
import type { BookHandle } from './Book3D'

/** Where the book stands (see turning.ts) when `centre` is in the middle of what is seen: step k at the middle of part k. */
export function bookAt(centre: number, middles: readonly number[]): number {
  const next = middles.findIndex((m) => centre < m)
  if (next === 0 || !middles.length || Number.isNaN(centre)) return 0
  if (next < 0) return middles.length - 1
  return next - 1 + (centre - middles[next - 1]) / (middles[next] - middles[next - 1])
}

/** The height of a book that stays above the words; the same as in landing.css. */
const stageHeight = (w: number, h: number) => Math.min(h * 0.46, w * 0.72)
/** Whether a book that stays above the words would leave them too little room to be read, for their size. */
export const coversWords = ({ w, h, header, rem }: { w: number; h: number; header: number; rem: number }): boolean =>
  h - header - stageHeight(w, h) < 15 * rem

/** Turns `book` with the scrolling. `page` holds the parts (data-part), and the stage and header that cover some of the window. */
export function useBookScroll(book: RefObject<BookHandle | null>, page: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const root = page.current
    if (!on || !root) return
    let middles: number[] = [], covered = 0, waiting = 0
    const turn = () => { waiting = 0; book.current?.set(bookAt(window.scrollY + (covered + document.documentElement.clientHeight) / 2, middles)) }
    const later = () => { waiting ||= requestAnimationFrame(turn) }
    const measure = () => {
      middles = Array.from(root.querySelectorAll('[data-part]')).map((p) => { const r = p.getBoundingClientRect(); return r.top + window.scrollY + r.height / 2 })
      const header = root.querySelector('header')!.offsetHeight, stage = root.querySelector<HTMLElement>('.tb-land__stage')
      // Beside the words the book covers nothing of them.
      const above = stage && stage.offsetWidth > root.offsetWidth * 0.8
      covered = header + (above ? stage.offsetHeight : 0)
      later()
    }
    const sizes = new ResizeObserver(measure)
    sizes.observe(root)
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
