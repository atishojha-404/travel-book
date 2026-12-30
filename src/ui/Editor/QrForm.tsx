// The Add QR code form: a link and a caption. Add stays disabled until the link can be a code.
import { useId, useState, type FormEvent, type RefObject } from 'react'
import type { LangId } from '../../core/lang'
import { QR_CAPTION_MAX, QR_LINK_MESSAGE, cleanQrLink, qrDefaultCaption } from '../../core/qrCode'
import { Button, Modal } from '../kit'

interface Props {
  /** The book's language: the caption starts as its "Scan to watch", and its spelling is checked in it. */
  lang: LangId
  onAdd(url: string, caption: string): void
  onCancel(): void
  returnFocusTo?: RefObject<HTMLElement | null>
}

export function QrForm({ lang, onAdd, onCancel, returnFocusTo }: Props) {
  const [link, setLink] = useState('')
  const [caption, setCaption] = useState(() => qrDefaultCaption(lang))
  const [shown, setShown] = useState(false) // the message waits for a blur or a paste
  const title = useId()
  const msg = useId()
  const valid = cleanQrLink(link) !== null
  const showMsg = shown && link.trim() !== '' && !valid
  const submit = (e: FormEvent) => { e.preventDefault(); const url = cleanQrLink(link); if (url) onAdd(url, caption) }
  return (
    <Modal label="Add QR code" labelledBy={title} onClose={onCancel} returnFocusTo={returnFocusTo}>
      <form onSubmit={submit}>
        <h2 id={title}>Add QR code</h2>
        <label className="tb-editor__field">
          <span>Link</span>
          <input aria-label="Link" className="tb-input" value={link} autoFocus placeholder="https://"
            aria-invalid={showMsg || undefined} aria-describedby={showMsg ? msg : undefined}
            onBlur={(e) => { if (e.target.value.trim() !== '') setShown(true) }} onPaste={() => setShown(true)} onChange={(e) => setLink(e.target.value)} />
        </label>
        {showMsg && <p id={msg} role="alert" className="tb-hint">{QR_LINK_MESSAGE}</p>}
        <label className="tb-editor__field">
          <span>Caption</span>
          <input aria-label="Caption" lang={lang} className="tb-input" value={caption} maxLength={QR_CAPTION_MAX} onChange={(e) => setCaption(e.target.value)} />
        </label>
        <p className="tb-hint">Anyone holding the printed book can open this link.</p>
        <div className="tb-dialog-actions">
          <Button type="button" onClick={onCancel}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid}>Add</Button>
        </div>
      </form>
    </Modal>
  )
}
