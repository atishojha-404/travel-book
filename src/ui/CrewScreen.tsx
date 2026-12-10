// Crew screen: the book's title and author, the people on the trip (name, nickname, face,
// dedication note), and live previews of the crew page and the selected person's dedication page.
// Every change is an undoable op that refreshes only the generated crew/dedication pages.
import { useEffect, useMemo, useState } from 'react'
import { applyCrew, setBookInfo } from '../core/crew'
import { DEDICATION_NOTE_MAX, MAX_CREW, layoutCrewPage, layoutDedicationPage } from '../core/layout/diary'
import type { MediaItem } from '../core/media'
import { uid, type Box, type CrewMember } from '../core/model'
import { usePhotoUrl } from './assets'
import { FaceCrop } from './FaceCrop'
import { PhotoGrid, PhotoThumb } from './PhotoGrid'
import { PageView } from './render/PageView'
import { coverFit } from './render/PhotoEl'
import { installFonts } from './render/fonts'
import { useBook } from './useBook'

const PREVIEW_SCALE = 2 // px per mm

const clean = (m: CrewMember): CrewMember =>
  Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)) as unknown as CrewMember

export function CrewScreen({ items }: { items: MediaItem[] }) {
  const { book, apply } = useBook()
  const [newName, setNewName] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [choosing, setChoosing] = useState<{ id: string; photoId: string | null } | null>(null)
  useEffect(() => { installFonts() }, [])

  const crew = book.crew
  const faceSections = useMemo(() => [{ key: 'all', items }], [items])
  const active = crew.find((c) => c.id === activeId) ?? crew[0] ?? null

  const set = (next: CrewMember[], mergeKey?: string) => apply(applyCrew(next), mergeKey ? { mergeKey } : undefined)
  const update = (id: string, patch: Partial<CrewMember>, mergeKey?: string) =>
    set(crew.map((c) => (c.id === id ? clean({ ...c, ...patch }) : c)), mergeKey)
  function move(i: number, d: number) {
    const next = crew.slice()
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    set(next)
  }
  function add() {
    const name = newName.trim()
    if (!name) return
    const member: CrewMember = { id: uid(), name }
    set([...crew, member])
    setActiveId(member.id)
    setNewName('')
  }

  // Previews: the crew page re-lays out only when something it draws changes.
  const crewSig = JSON.stringify(crew.map((c) => [c.name, c.nickname, c.facePhotoId, c.faceCrop]))
  const crewPage = useMemo(() => layoutCrewPage(book), [crewSig, book.trim, book.dateRange, book.safe, book.gutterSafe]) // eslint-disable-line react-hooks/exhaustive-deps
  const dedication = useMemo(() => layoutDedicationPage(book, active), [active, book.author, book.trim, book.safe, book.gutterSafe]) // eslint-disable-line react-hooks/exhaustive-deps

  const field = { display: 'flex', flexDirection: 'column' as const, gap: 2, fontSize: 13 }
  return (
    <div data-testid="crew-screen" style={{ display: 'flex', gap: 24, height: '100%', minHeight: 0, padding: 16, boxSizing: 'border-box' }}>
      <div style={{ flex: 1, minWidth: 320, overflowY: 'auto', paddingRight: 8 }}>
        <section aria-label="Book" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <label style={{ ...field, flex: 2, minWidth: 160 }}>Title
            <input value={book.title} onChange={(e) => apply(setBookInfo({ title: e.target.value }), { mergeKey: 'info:title' })} />
          </label>
          <label style={{ ...field, flex: 1, minWidth: 120 }}>Made by
            <input value={book.author} onChange={(e) => apply(setBookInfo({ author: e.target.value }), { mergeKey: 'info:author' })} />
          </label>
        </section>

        <h2 style={{ fontSize: 18, margin: '0 0 8px' }}>Who was on this trip</h2>
        <p style={{ margin: '0 0 8px', fontSize: 13, opacity: 0.75 }}>The crew page&apos;s names and faces are regenerated from this list; anything you added to that page yourself is kept.</p>
        <form onSubmit={(e) => { e.preventDefault(); add() }} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input aria-label="New person name" placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ flex: 1 }} />
          <button type="submit" disabled={!newName.trim()}>Add person</button>
        </form>
        {crew.length > MAX_CREW && <p role="status" style={{ color: '#b3261e', margin: '0 0 8px' }}>Crew page fits {MAX_CREW} people</p>}

        <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {crew.map((m, i) => (
            <li key={m.id} data-testid="crew-member" onFocus={() => setActiveId(m.id)} onClick={() => setActiveId(m.id)}
              style={{ border: `2px solid ${active?.id === m.id ? 'var(--accent)' : 'var(--border)'}`, borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <FaceAvatar photoId={m.facePhotoId} crop={m.faceCrop} />
                <div style={{ display: 'flex', gap: 8, flex: 1, flexWrap: 'wrap' }}>
                  <div style={{ ...field, flex: 1, minWidth: 120 }}>
                    <NameField value={m.name} onCommit={(name) => update(m.id, { name }, `name:${m.id}`)} />
                  </div>
                  <label style={{ ...field, flex: 1, minWidth: 100 }}>Nickname
                    <input value={m.nickname ?? ''} onChange={(e) => update(m.id, { nickname: e.target.value || undefined }, `nick:${m.id}`)} />
                  </label>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button type="button" aria-label="Move up" title="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button type="button" aria-label="Move down" title="Move down" disabled={i === crew.length - 1} onClick={() => move(i, 1)}>↓</button>
                  </div>
                  <button type="button" onClick={() => set(crew.filter((c) => c.id !== m.id))}>Remove</button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => setChoosing(choosing?.id === m.id ? null : { id: m.id, photoId: null })}>Choose face</button>
                {m.facePhotoId && <button type="button" onClick={() => update(m.id, { facePhotoId: undefined, faceCrop: undefined })}>Remove face</button>}
              </div>
              {choosing?.id === m.id && (
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                  {choosing.photoId === null ? (
                    <>
                      <p style={{ margin: '0 0 6px', fontSize: 13 }}>Pick a photo with {m.name}&apos;s face.</p>
                      <PhotoGrid label="Photos to choose a face from" sections={faceSections} itemKey={(it) => it.id} cellW={100} cellH={80} gap={4}
                        style={{ flex: 'none', height: 230 }}
                        renderItem={(it) => (
                          <button type="button" aria-label={it.relPath} title={it.relPath} onClick={() => setChoosing({ id: m.id, photoId: it.id })}
                            style={{ width: '100%', height: '100%', padding: 0, border: '1px solid #0002', background: 'none', cursor: 'pointer' }}>
                            <PhotoThumb id={it.id} alt={it.relPath} />
                          </button>
                        )} />
                    </>
                  ) : (
                    <FaceCrop photoId={choosing.photoId} initial={choosing.photoId === m.facePhotoId ? m.faceCrop : undefined}
                      onUse={(faceCrop) => { update(m.id, { facePhotoId: choosing.photoId!, faceCrop }); setChoosing(null) }}
                      onCancel={() => setChoosing(null)} />
                  )}
                </div>
              )}
              <label style={field}>Dedication note
                <textarea rows={3} maxLength={DEDICATION_NOTE_MAX} value={m.note ?? ''}
                  placeholder="A few words for this person's own copy of the book"
                  onChange={(e) => update(m.id, { note: e.target.value.slice(0, DEDICATION_NOTE_MAX) || undefined }, `note:${m.id}`)} />
              </label>
              <span data-testid="note-counter" style={{ fontSize: 12, opacity: 0.7, alignSelf: 'flex-end' }}>{(m.note ?? '').length} / {DEDICATION_NOTE_MAX}</span>
            </li>
          ))}
        </ol>
      </div>

      <aside style={{ flex: 'none', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <figure style={{ margin: 0 }}>
          <figcaption style={{ fontSize: 13, marginBottom: 4 }}>Crew page</figcaption>
          <div data-testid="crew-preview"><PageView page={crewPage} book={book} scale={PREVIEW_SCALE} style={{ boxShadow: '0 2px 10px #0004' }} /></div>
        </figure>
        <figure style={{ margin: 0 }}>
          <figcaption style={{ fontSize: 13, marginBottom: 4 }}>Dedication{active ? `: ${active.name}'s copy` : ' (shared copy)'}</figcaption>
          <div data-testid="dedication-preview"><PageView page={dedication} book={book} scale={PREVIEW_SCALE} style={{ boxShadow: '0 2px 10px #0004' }} /></div>
        </figure>
      </aside>
    </div>
  )
}

/** Name input that never commits an empty name: it shows an error and reverts on blur. */
function NameField({ value, onCommit }: { value: string; onCommit(name: string): void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const empty = text.trim() === ''
  return (
    <>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 13 }}>Name
        <input value={text} aria-invalid={empty} onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) onCommit(e.target.value.trim()) }}
          onBlur={() => setText(empty ? value : text.trim())} />
      </label>
      {empty && <span role="alert" style={{ color: '#b3261e', fontSize: 12 }}>Name is required</span>}
    </>
  )
}

const AVATAR = 56

/** The chosen face as shown on the crew page: the crop, cover-fitted, in a circle. */
function FaceAvatar({ photoId, crop }: { photoId?: string; crop?: Box }) {
  const src = usePhotoUrl(photoId ?? '')
  const [nat, setNat] = useState<{ url: string; w: number; h: number } | null>(null)
  const url = photoId && src.state === 'ready' ? src.value : null
  const fit = url && nat?.url === url ? coverFit(crop ?? { x: 0, y: 0, w: 1, h: 1 }, nat, { w: AVATAR, h: AVATAR }) : null
  return (
    <div aria-hidden style={{ width: AVATAR, height: AVATAR, borderRadius: '50%', overflow: 'hidden', flex: 'none', background: '#0002', position: 'relative' }}>
      {url && (
        <img data-testid="avatar-img" src={url} alt="" draggable={false}
          onLoad={(e) => setNat({ url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={{ position: 'absolute', maxWidth: 'none', visibility: fit ? 'visible' : 'hidden', ...(fit ?? {}) }} />
      )}
    </div>
  )
}
