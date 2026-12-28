// What was just done, or why it can't be, at the foot of the pages: seen for a moment, and read out.
import { useEffect, useState } from 'react'
import type { Said } from './useArrange'

const SHOWN_MS = 4000

export function SaidLine({ said }: { said: Said | null }) {
  const [gone, setGone] = useState(0)
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(() => setGone(said.n), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [said])
  // The box is there from the start: words that come with a new one are not always read out.
  return (
    <div role="status" aria-label="What was done" className="tb-said" data-testid="editor-said">
      {said && gone < said.n && <span key={said.n} className={said.quiet ? 'tb-sr-only' : 'tb-said__words'}>{said.text}</span>}
    </div>
  )
}
