import { useEffect, useRef, useState, type Ref, type RefObject } from 'react'
import { loadFile } from '../platform/latePart'
import { publicUrl } from '../platform/publicUrl'
import { Button, Modal } from './kit'

const dir = publicUrl('licenses/')

/** "Credits & licences" button: opens a dialog showing licenses/THIRD-PARTY.md as plain text (never as HTML). */
export function CreditsLink() {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return (
    <>
      <CreditsButton ref={opener} onClick={() => setOpen(true)} />
      {open && <CreditsDialog opener={opener} onClose={() => setOpen(false)} />}
    </>
  )
}

export const CreditsButton = ({ ref, onClick }: { ref?: Ref<HTMLButtonElement>; onClick(): void }) => (
  <Button variant="ghost" size="sm" ref={ref} title="Credits & licences" onClick={onClick}>Credits &amp; licences</Button>
)

export function CreditsDialog({ opener, onClose }: { opener: RefObject<HTMLButtonElement | null>; onClose(): void }) {
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    loadFile(`${dir}THIRD-PARTY.md`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => { if (live) setText(t) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])
  return (
    <Modal labelledBy="credits-title" data-testid="credits-dialog" className="tb-credits" onClose={onClose} returnFocusTo={opener}>
      <h2 id="credits-title">Credits &amp; licences</h2>
      <pre data-testid="credits-text" className="tb-credits__text" tabIndex={0} role="region" aria-label="Licence text">
        {failed ? 'Could not load the credits.' : text ?? 'Loading…'}
      </pre>
      <p className="tb-credits__links">
        <a href={`${dir}LGPL-3.0.txt`} target="_blank" rel="noreferrer">LGPL-3.0 licence text</a>{' · '}
        <a href={`${dir}SOURCES.txt`} target="_blank" rel="noreferrer">libheif / libde265 source</a>{' · '}
        <a href={`${dir}NPM-LICENSES.txt`} target="_blank" rel="noreferrer">npm package licence notices</a>
      </p>
      <div className="tb-dialog-actions"><Button onClick={onClose}>Close</Button></div>
    </Modal>
  )
}
