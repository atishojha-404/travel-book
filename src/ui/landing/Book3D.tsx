// The book in space: six stiff leaves of ordinary page elements, turned by CSS. What it looks like is in landing.css.
import { useCallback, useImperativeHandle, useRef, type CSSProperties, type ReactNode, type Ref } from 'react'
import { LEAVES, bookShift, facesNear, leafLift, leafTurn, piles, placeOf } from './turning'

export interface BookHandle {
  /** Turns the book to a place (see turning.ts) without drawing its pages anew. */
  set(at: number): void
  /** Leans it, in degrees. */
  lean(x: number, y: number): void
}

const leaves = Array.from({ length: LEAVES }, (_, n) => n)
const leafVars = (at: number, n: number): Record<string, string> => ({
  '--turn': `${leafTurn(at, n)}deg`, '--lift': String(leafLift(at, n)), visibility: facesNear(at).includes(n) ? 'visible' : 'hidden',
})
const bookVars = (at: number): Record<string, string> => ({
  '--shift': String(bookShift(at)), '--closed': String(Math.abs(bookShift(at)) * 2), '--right': String(piles(at).right), '--left': String(piles(at).left),
})
/** Only what is new: each change has the browser look at the element again. */
const put = (el: HTMLElement, vars: Record<string, string>) => { for (const [k, v] of Object.entries(vars)) if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v) }
const near = (at: number) => String(Math.round(placeOf(at)))

/** Without a `label` it is only decoration. `faces`: front and back of each leaf, in reading order; the first is the cover and the last the back. */
export function Book3D({ at, faces, label, ref }: { at: number; faces: readonly ReactNode[]; label: string; ref?: Ref<BookHandle> }) {
  const root = useRef<HTMLDivElement>(null)
  const set = useCallback((to: number) => {
    const el = root.current
    if (!el) return
    el.dataset.at = near(to)
    el.querySelectorAll<HTMLElement>('[data-moves]').forEach((e) => put(e, bookVars(to)))
    el.querySelectorAll<HTMLElement>('.tb-book3d__leaf').forEach((leaf, n) => put(leaf, leafVars(to, n)))
  }, [])
  useImperativeHandle(ref, () => ({
    set,
    lean(x, y) { const el = root.current?.querySelector<HTMLElement>('.tb-book3d__tilt'); if (el) put(el, { '--lean-x': `${x}deg`, '--lean-y': `${y}deg` }) },
  }), [set])

  const vars = bookVars(at) as CSSProperties
  return (
    <div ref={root} className="tb-book3d" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} data-at={near(at)}>
      <div className="tb-book3d__tilt" aria-hidden="true" inert>
        <div className="tb-book3d__body" data-moves="" style={vars}>
        <div className="tb-book3d__shadow" data-moves="" style={vars} />
        <div className="tb-book3d__edge tb-book3d__edge--left" data-moves="" style={vars} />
        <div className="tb-book3d__edge" data-moves="" style={vars} />
        {leaves.map((n) => (
          <div key={n} className={`tb-book3d__leaf${n === 0 || n === LEAVES - 1 ? ' tb-book3d__leaf--board' : ''}`} style={leafVars(at, n) as CSSProperties}>
            <div className="tb-book3d__face">{faces[2 * n]}</div>
            <div className="tb-book3d__face tb-book3d__face--back">{faces[2 * n + 1]}</div>
          </div>
        ))}
        </div>
      </div>
    </div>
  )
}
