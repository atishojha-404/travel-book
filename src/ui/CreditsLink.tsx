import { useEffect, useRef, useState } from 'react'
import { Button } from './kit'

const dir = `${import.meta.env.BASE_URL}licenses/`

/** "Credits & licences" button: opens a dialog showing licenses/THIRD-PARTY.md as plain text (never as HTML). */
export function CreditsLink() {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return (
    <>
      <Button variant="ghost" size="sm" ref={opener} onClick={() => setOpen(true)}>Credits &amp; licences</Button>
      {open && <CreditsDialog onClose={() => { setOpen(false); opener.current?.focus() }} />}
    </>
  )
}

function CreditsDialog({ onClose }: { onClose(): void }) {
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    fetch(`${dir}THIRD-PARTY.md`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => { if (live) setText(t) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])
  useEffect(() => { box.current?.querySelector('button')?.focus() }, [])
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return }
    if (e.key !== 'Tab') return
    // Keep focus inside the dialog.
    const items = Array.from(box.current!.querySelectorAll<HTMLElement>('button, a[href]'))
    const first = items[0], last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
  return (
    <div className="tb-dialog-backdrop" onKeyDown={onKey} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="credits-title" data-testid="credits-dialog" className="tb-dialog tb-credits">
        <h2 id="credits-title">Credits &amp; licences</h2>
        <pre data-testid="credits-text" className="tb-credits__text">
          {failed ? 'Could not load the credits.' : text ?? 'Loading…'}
        </pre>
        <p className="tb-credits__links">
          <a href={`${dir}LGPL-3.0.txt`} target="_blank" rel="noreferrer">LGPL-3.0 licence text</a>{' · '}
          <a href={`${dir}SOURCES.txt`} target="_blank" rel="noreferrer">libheif / libde265 source</a>{' · '}
          <a href={`${dir}NPM-LICENSES.txt`} target="_blank" rel="noreferrer">npm package licence notices</a>
        </p>
        <div className="tb-dialog-actions"><Button onClick={onClose}>Close</Button></div>
      </div>
    </div>
  )
}
