// Loading the app anew with a trip open: the book is kept first, and nothing is lost without the person knowing.
import { useEffect, useRef, useState } from 'react'
import { restart } from './restart'
import { useBook } from './useBook'

/**
 * `busy`: something runs that would be lost, an export or a save. `then`: what to do after pressing Save, as said when
 * the book can't be kept. `before` is called right before it happens.
 */
export function useRestart(busy: boolean, then: string, before?: () => void) {
  const { settle, projectState } = useBook()
  const [problem, setProblem] = useState<string | null>(null)
  const [going, setGoing] = useState(false)
  const now = useRef({ busy, projectState })
  now.current = { busy, projectState }

  // Where nothing is loaded anew, the button pressed gets the focus back, once it can be pressed again.
  const pressed = useRef<HTMLElement | null>(null)
  useEffect(() => { if (!going) { pressed.current?.focus(); pressed.current = null } }, [going])

  async function go() {
    setProblem(null); setGoing(true)
    // A field commits what was typed as it is left.
    if (document.activeElement instanceof HTMLElement) { pressed.current = document.activeElement; pressed.current.blur() }
    await new Promise((ok) => setTimeout(ok, 0))
    const unfinished = document.querySelector<HTMLElement>('[data-unfinished]')
    if (unfinished) { pressed.current = null; setGoing(false); setProblem('Add or clear the name you typed first.'); unfinished.focus(); return }
    const kept = await settle()
    if (now.current.busy) { setGoing(false); return }
    if (!kept && now.current.projectState !== 'saved') {
      setGoing(false); setProblem(`The last changes could not be kept in this browser. Press Save first, then ${then}.`)
      return
    }
    before?.()
    restart()
  }
  return { go, going, problem }
}
