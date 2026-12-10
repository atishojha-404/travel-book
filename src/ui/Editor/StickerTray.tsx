// Bundled stickers by category, the book's uploaded stickers, and the upload button.
// Click a sticker to add it to the current page, or drag it onto a page.
import { useState, type ChangeEvent } from 'react'
import type { Book } from '../../core/model'
import { useStickerUrl } from '../assets'
import { STICKER_CATEGORIES, STICKER_MIME, bundledStickerUrl, type StickerDef } from '../stickers'

interface Props {
  stickers: StickerDef[]
  userStickers: Book['userStickers']
  onAdd(stickerId: string): void
  onUpload(file: File): Promise<void>
}

const cell = { width: 40, height: 40, padding: 4, border: '1px solid transparent', borderRadius: 6, background: 'none', cursor: 'grab' } as const

function StickerImg({ id, url }: { id: string; url: string | null }) {
  return url ? <img src={url} alt="" draggable={false} loading="lazy" style={{ width: '100%', height: '100%', pointerEvents: 'none' }} /> : <span title={id}>?</span>
}

function UserSticker({ id, userStickers, onAdd }: { id: string; userStickers: Book['userStickers']; onAdd(id: string): void }) {
  const sid = `user:${id}`
  const url = useStickerUrl(sid, userStickers)
  return (
    <button type="button" aria-label="Uploaded sticker" title="Uploaded sticker" draggable style={cell}
      onDragStart={(e) => { e.dataTransfer.setData(STICKER_MIME, sid); e.dataTransfer.effectAllowed = 'copy' }}
      onClick={() => onAdd(sid)}>
      <StickerImg id={sid} url={url.state === 'ready' ? url.value : null} />
    </button>
  )
}

export function StickerTray({ stickers, userStickers, onAdd, onUpload }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setError(null)
    if (!/^image\/(png|svg\+xml)$/.test(file.type) && !/\.(png|svg)$/i.test(file.name)) { setError('Stickers must be PNG or SVG.'); input.value = ''; return }
    setBusy(true)
    try { await onUpload(file) } catch (err) { setError(`Could not save the sticker: ${err instanceof Error ? err.message : String(err)}`) } finally { setBusy(false); input.value = '' }
  }

  const cats = [...STICKER_CATEGORIES, ...new Set(stickers.map((s) => s.category).filter((c) => !(STICKER_CATEGORIES as readonly string[]).includes(c)))]
  return (
    <aside aria-label="Stickers" style={{ width: 220, flex: 'none', overflowY: 'auto', textAlign: 'left', padding: '8px 10px', borderRight: '1px solid var(--border)' }}>
      <h2 style={{ fontSize: 16, margin: '4px 0 8px' }}>Stickers</h2>
      <label style={{ display: 'inline-block', padding: '4px 10px', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', fontSize: 14 }}>
        {busy ? 'Saving…' : 'Upload sticker'}
        <input type="file" accept="image/png,image/svg+xml,.png,.svg" aria-label="Upload sticker" onChange={upload}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }} />
      </label>
      {error && <p role="alert" style={{ color: '#b5452f', fontSize: 13 }}>{error}</p>}
      {userStickers.length > 0 && (
        <section>
          <h3 style={{ fontSize: 13, margin: '10px 0 4px', textTransform: 'capitalize' }}>Yours</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
            {userStickers.map((u) => <UserSticker key={u.id} id={u.id} userStickers={userStickers} onAdd={onAdd} />)}
          </div>
        </section>
      )}
      {cats.map((c) => {
        const list = stickers.filter((s) => s.category === c)
        if (!list.length) return null
        return (
          <section key={c}>
            <h3 style={{ fontSize: 13, margin: '10px 0 4px', textTransform: 'capitalize' }}>{c}</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
              {list.map((s) => (
                <button key={s.id} type="button" aria-label={s.label} title={s.label} draggable style={cell}
                  onDragStart={(e) => { e.dataTransfer.setData(STICKER_MIME, s.id); e.dataTransfer.effectAllowed = 'copy' }}
                  onClick={() => onAdd(s.id)}>
                  <StickerImg id={s.id} url={bundledStickerUrl(s.id)} />
                </button>
              ))}
            </div>
          </section>
        )
      })}
    </aside>
  )
}
