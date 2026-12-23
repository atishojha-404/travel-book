// Bundled stickers by category, the book's uploaded stickers, and the upload button.
// Click a sticker to add it to the current page, or drag it onto a page.
import { Upload } from 'lucide-react'
import { useState, type ChangeEvent } from 'react'
import type { Book } from '../../core/model'
import { useStickerUrl } from '../assets'
import { STICKER_CATEGORIES, STICKER_MIME, bundledStickerUrl, type StickerDef } from '../stickers'

interface Props {
  stickers: StickerDef[]
  userStickers: Book['userStickers']
  onAdd(stickerId: string): void
  onUpload(file: File): Promise<void>
  /** In a drawer, which has the heading: only what is under it. */
  bare?: boolean
}

function StickerImg({ id, url }: { id: string; url: string | null }) {
  return url ? <img src={url} alt="" draggable={false} loading="lazy" className="tb-editor__sticker-img" /> : <span title={id}>?</span>
}

function UserSticker({ id, userStickers, onAdd }: { id: string; userStickers: Book['userStickers']; onAdd(id: string): void }) {
  const sid = `user:${id}`
  const url = useStickerUrl(sid, userStickers)
  return (
    <button type="button" aria-label="Uploaded sticker" title="Uploaded sticker" draggable className="tb-editor__sticker"
      onDragStart={(e) => { e.dataTransfer.setData(STICKER_MIME, sid); e.dataTransfer.effectAllowed = 'copy' }}
      onClick={() => onAdd(sid)}>
      <StickerImg id={sid} url={url.state === 'ready' ? url.value : null} />
    </button>
  )
}

export function StickerTray({ stickers, userStickers, onAdd, onUpload, bare = false }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setError(null)
    if (!/^image\/(png|svg\+xml)$/.test(file.type)) { setError('Stickers must be PNG or SVG.'); input.value = ''; return }
    setBusy(true)
    try { await onUpload(file) } catch (err) { setError(`Could not save the sticker: ${err instanceof Error ? err.message : String(err)}`) } finally { setBusy(false); input.value = '' }
  }

  const cats = [...STICKER_CATEGORIES, ...new Set(stickers.map((s) => s.category).filter((c) => !(STICKER_CATEGORIES as readonly string[]).includes(c)))]
  const tray = (
    <>
      <p className="tb-hint">{bare ? 'Tap to add to the page.' : 'Click to add, or drag onto a page.'}</p>
      <label className="tb-btn tb-btn--secondary tb-btn--sm tb-filebtn tb-editor__upload">
        <Upload aria-hidden="true" className="tb-icon" />
        {busy ? 'Saving…' : 'Upload sticker'}
        <input type="file" accept="image/png,image/svg+xml,.png,.svg" aria-label="Upload sticker" onChange={upload} className="tb-filebtn__input" />
      </label>
      {error && <p role="alert" className="tb-editor__error">{error}</p>}
      {userStickers.length > 0 && (
        <section>
          <h3 className="tb-editor__section">Yours</h3>
          <div className="tb-editor__stickers">
            {userStickers.map((u) => <UserSticker key={u.id} id={u.id} userStickers={userStickers} onAdd={onAdd} />)}
          </div>
        </section>
      )}
      {cats.map((c) => {
        const list = stickers.filter((s) => s.category === c)
        if (!list.length) return null
        return (
          <section key={c}>
            <h3 className="tb-editor__section">{c}</h3>
            <div className="tb-editor__stickers">
              {list.map((s) => (
                <button key={s.id} type="button" aria-label={s.label} title={s.label} draggable className="tb-editor__sticker"
                  onDragStart={(e) => { e.dataTransfer.setData(STICKER_MIME, s.id); e.dataTransfer.effectAllowed = 'copy' }}
                  onClick={() => onAdd(s.id)}>
                  <StickerImg id={s.id} url={bundledStickerUrl(s.id)} />
                </button>
              ))}
            </div>
          </section>
        )
      })}
    </>
  )
  if (bare) return tray
  return (
    <aside aria-label="Stickers" className="tb-editor__panel tb-editor__panel--tray">
      <h2 className="tb-editor__title">Stickers</h2>
      {tray}
    </aside>
  )
}
