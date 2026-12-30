// Crew screen: the book's title and author, the people on the trip (name, nickname, face,
// dedication note), and live previews of the crew page and the selected person's dedication page.
// Every change is an undoable op that refreshes only the generated crew/dedication pages.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, FileDown, FileUp, ImagePlus, Trash2, UserPlus } from 'lucide-react'
import { applyCrew, setBookInfo, setCopyNameOnCover } from '../core/crew'
import { langOf } from '../core/lang'
import { hasNoPhoto } from '../core/layout/coverLayout'
import { coverHeroId } from '../core/look'
import { coverForCopy } from '../core/pdf/plan'
import { addFriendNotes, EMPTY_NOTES_FILE, friendNotesEmpty, friendNotesProblem, MAX_NOTES_FILE_BYTES, friendNotesSummary, NOT_A_NOTES_FILE, notesFileDays, notesFileHtml, notesFileName, readNotesFile } from '../core/friendNotes'
import { downloadBlob } from '../platform/download'
import { DEDICATION_NOTE_MAX, MAX_CREW, layoutCrewPage, layoutDedicationPage } from '../core/layout/diary'
import type { MediaItem } from '../core/media'
import { uid, type Box, type CrewMember } from '../core/model'
import { useArrangement } from './arrangement'
import { usePhotoUrl } from './assets'
import { FaceCrop } from './FaceCrop'
import { Button, Card, IconButton } from './kit'
import { PhotoGrid, PhotoThumb } from './PhotoGrid'
import { PageView } from './render/PageView'
import { coverFit } from '../core/style'
import { coverChoice } from '../core/styles'
import { installFonts } from './render/fonts'
import { useBook } from './useBook'
import { useWidth } from './useWidth'

const PREVIEW_SCALE = 2 // px per mm, at most

const clean = (m: CrewMember): CrewMember =>
  Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)) as unknown as CrewMember

export function CrewScreen({ items }: { items: MediaItem[] }) {
  const { book, apply, keepVersion } = useBook()
  const [newName, setNewName] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [choosing, setChoosing] = useState<{ id: string; photoId: string | null } | null>(null)
  const [coverOpen, setCoverOpen] = useState<string | null>(null)
  const [notesMsg, setNotesMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const chooseBtn = useRef<Record<string, HTMLButtonElement | null>>({})
  const coverBtn = useRef<Record<string, HTMLButtonElement | null>>({})
  useEffect(() => { installFonts() }, [])
  const closeFace = (id: string) => { setChoosing(null); chooseBtn.current[id]?.focus() }

  const crew = book.crew
  const bookItems = useMemo(() => {
    const ids = new Set(book.photos.map((p) => p.id))
    return [{ key: 'all', items: items.filter((it) => ids.has(it.id)) }]
  }, [items, book.photos])
  const noCoverPhoto = hasNoPhoto(coverChoice(book).design)
  // A design without photos only remembers one.
  const bookCoverId = noCoverPhoto ? null : coverHeroId(book)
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

  const saveNotesFile = (m: CrewMember) => {
    const html = notesFileHtml({ memberId: m.id, memberName: m.name, title: book.title, days: notesFileDays(book, items), notes: {}, other: '' })
    downloadBlob(notesFileName('for', m.name), new Blob([html], { type: 'text/html' }))
  }
  async function addNotes(file: File | undefined) {
    if (!file) return
    if (file.size > MAX_NOTES_FILE_BYTES) { setNotesMsg({ ok: false, text: NOT_A_NOTES_FILE }); return }
    const parsed = readNotesFile(await file.text())
    const problem = parsed ? friendNotesProblem(parsed, book) : NOT_A_NOTES_FILE
    if (!parsed || problem) { setNotesMsg({ ok: false, text: problem ?? NOT_A_NOTES_FILE }); return }
    if (friendNotesEmpty(parsed)) { setNotesMsg({ ok: false, text: EMPTY_NOTES_FILE }); return }
    void keepVersion('before-notes')
    apply(addFriendNotes(parsed, items))
    setNotesMsg({ ok: true, text: friendNotesSummary(parsed, book) })
  }

  // Previews: the crew page re-lays out only when something it draws changes.
  const crewSig = JSON.stringify(crew.map((c) => [c.name, c.nickname, c.facePhotoId, c.faceCrop]))
  const crewPage = useMemo(() => layoutCrewPage(book), [crewSig, book.trim, book.dateRange, book.safe, book.gutterSafe]) // eslint-disable-line react-hooks/exhaustive-deps
  const dedication = useMemo(() => layoutDedicationPage(book, active), [active, book.author, book.trim, book.safe, book.gutterSafe]) // eslint-disable-line react-hooks/exhaustive-deps

  const copyCover = useMemo(() => coverForCopy(book, active), [book, active])

  const { size } = useArrangement()
  const previews = useRef<HTMLElement>(null)
  const room = useWidth(previews)
  const previewScale = size === 'wide' || room === null ? PREVIEW_SCALE : Math.min(PREVIEW_SCALE, room / book.trim.w)

  return (
    <div data-testid="crew-screen" className="tb-crew">
      <div className="tb-crew__main">
        <Card title="Book" className="tb-crew__book">
          <div className="tb-crew__fields">
            <label className="tb-crew__field tb-crew__field--wide">Title
              <input className="tb-input" lang={langOf(book)} value={book.title} onChange={(e) => apply(setBookInfo({ title: e.target.value }), { mergeKey: 'info:title' })} />
            </label>
            <label className="tb-crew__field">Made by
              <input className="tb-input" value={book.author} onChange={(e) => apply(setBookInfo({ author: e.target.value }), { mergeKey: 'info:author' })} />
            </label>
          </div>
        </Card>

        <Card title="Who was on this trip" className="tb-crew__add">
          <p className="tb-hint tb-crew__hint">The crew page&apos;s names and faces are regenerated from this list; anything you added to that page yourself is kept.</p>
          <form className="tb-crew__addrow" onSubmit={(e) => { e.preventDefault(); add() }}>
            <input className="tb-input" aria-label="New person name" placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)}
              data-unfinished={newName.trim() ? '' : undefined} />
            <Button type="submit" variant="primary" icon={<UserPlus size={16} />} disabled={!newName.trim()}>Add person</Button>
          </form>
          <div className="tb-row">
            <label className="tb-btn tb-btn--secondary tb-btn--sm tb-filebtn">
              <FileUp className="tb-icon" aria-hidden="true" />
              Add notes from a friend
              <input type="file" accept=".html,text/html" aria-label="Add notes from a friend" className="tb-filebtn__input"
                onChange={(e) => { const input = e.currentTarget; void addNotes(input.files?.[0]).finally(() => { input.value = '' }) }} />
            </label>
          </div>
          {notesMsg && <p role={notesMsg.ok ? 'status' : 'alert'} className={notesMsg.ok ? 'tb-hint' : 'tb-crew__error'}>{notesMsg.text}</p>}
          {crew.length > MAX_CREW && <p role="status" className="tb-crew__warn">Crew page fits {MAX_CREW} people</p>}
        </Card>

        <ol className="tb-crew__list">
          {crew.map((m, i) => (
            <li key={m.id} data-testid="crew-member" onFocus={() => setActiveId(m.id)} onClick={() => setActiveId(m.id)}>
              <Card className={`tb-crew__person${active?.id === m.id ? ' tb-crew__person--active' : ''}`}>
                <div className="tb-crew__head">
                  <FaceAvatar photoId={m.facePhotoId} crop={m.faceCrop} name={m.name} />
                  <div className="tb-crew__names">
                    <div className="tb-crew__namefield">
                      <NameField value={m.name} onCommit={(name) => update(m.id, { name }, `name:${m.id}`)} />
                    </div>
                    <label className="tb-crew__field">Nickname
                      <input className="tb-input" value={m.nickname ?? ''} onChange={(e) => update(m.id, { nickname: e.target.value || undefined }, `nick:${m.id}`)} />
                    </label>
                  </div>
                  <div className="tb-crew__tools">
                    <IconButton label="Move up" icon={<ArrowUp size={16} />} disabled={i === 0} onClick={() => move(i, -1)} />
                    <IconButton label="Move down" icon={<ArrowDown size={16} />} disabled={i === crew.length - 1} onClick={() => move(i, 1)} />
                    <IconButton label="Remove" icon={<Trash2 size={16} />} className="tb-crew__remove" onClick={() => set(crew.filter((c) => c.id !== m.id))} />
                  </div>
                </div>
                <div className="tb-row">
                  <Button size="sm" ref={(el) => { chooseBtn.current[m.id] = el }} icon={<ImagePlus size={14} />} onClick={() => { setCoverOpen(null); setChoosing(choosing?.id === m.id ? null : { id: m.id, photoId: null }) }}>Choose face</Button>
                  <Button size="sm" icon={<FileDown size={14} />} onClick={() => saveNotesFile(m)}>Notes file</Button>
                  {m.facePhotoId && <Button size="sm" variant="ghost" onClick={() => update(m.id, { facePhotoId: undefined, faceCrop: undefined })}>Remove face</Button>}
                </div>
                {choosing?.id === m.id && choosing.photoId === null && (
                  <div className="tb-crew__chooser">
                    <p className="tb-hint tb-crew__hint">Pick a photo with {m.name}&apos;s face.</p>
                    <PhotoGrid label="Photos to choose a face from" sections={faceSections} itemKey={(it) => it.id} cellW={100} cellH={80} gap={4}
                      style={{ flex: 'none', height: 230 }}
                      renderItem={(it) => (
                        <button type="button" className="tb-crew__facebtn" aria-label={it.relPath} title={it.relPath} onClick={() => setChoosing({ id: m.id, photoId: it.id })}>
                          <PhotoThumb id={it.id} alt={it.relPath} />
                        </button>
                      )} />
                  </div>
                )}
                {choosing?.id === m.id && choosing.photoId !== null && (
                  <FaceCrop photoId={choosing.photoId} initial={choosing.photoId === m.facePhotoId ? m.faceCrop : undefined}
                    onUse={(faceCrop) => { update(m.id, { facePhotoId: choosing.photoId!, faceCrop }); closeFace(m.id) }}
                    onCancel={() => closeFace(m.id)} />
                )}
                <div className="tb-crew__cover">
                  <div className="tb-row">
                    <span className="tb-crew__label">Cover photo</span>
                    {(m.coverPhotoId ?? bookCoverId) && <div data-testid="cover-thumb" className="tb-crew__covthumb" aria-hidden><PhotoThumb id={(m.coverPhotoId ?? bookCoverId)!} alt="" /></div>}
                    {noCoverPhoto ? <span className="tb-hint">This cover has no photo.</span> : !m.coverPhotoId && <span className="tb-hint">Same as the book</span>}
                    <Button size="sm" ref={(el) => { coverBtn.current[m.id] = el }} icon={<ImagePlus size={14} />} onClick={() => { setChoosing(null); setCoverOpen(coverOpen === m.id ? null : m.id) }}>Choose cover photo</Button>
                    {m.coverPhotoId && <Button size="sm" variant="ghost" onClick={() => { update(m.id, { coverPhotoId: undefined }); coverBtn.current[m.id]?.focus() }}>Use the book&apos;s cover</Button>}
                  </div>
                  {coverOpen === m.id && (
                    <div className="tb-crew__chooser">
                      <PhotoGrid label="Photos to choose a cover from" sections={bookItems} itemKey={(it) => it.id} cellW={100} cellH={80} gap={4}
                        style={{ flex: 'none', height: 230 }}
                        renderItem={(it) => (
                          <button type="button" className="tb-crew__facebtn" aria-label={it.relPath} title={it.relPath}
                            onClick={() => { update(m.id, { coverPhotoId: it.id }); setCoverOpen(null); coverBtn.current[m.id]?.focus() }}>
                            <PhotoThumb id={it.id} alt={it.relPath} />
                          </button>
                        )} />
                    </div>
                  )}
                </div>
                <div className="tb-crew__note">
                  <label className="tb-crew__label">Dedication note
                    <textarea className="tb-input" rows={3} lang={langOf(book)} maxLength={DEDICATION_NOTE_MAX} value={m.note ?? ''} aria-describedby={`note-counter-${m.id}`}
                      placeholder="A few words for this person's own copy of the book"
                      onChange={(e) => update(m.id, { note: e.target.value.slice(0, DEDICATION_NOTE_MAX) || undefined }, `note:${m.id}`)} />
                  </label>
                  <span id={`note-counter-${m.id}`} data-testid="note-counter" className="tb-crew__counter">{(m.note ?? '').length} / {DEDICATION_NOTE_MAX}</span>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      </div>

      <aside ref={previews} className="tb-crew__previews">
        <figure className="tb-crew__figure">
          <figcaption>Crew page</figcaption>
          <div data-testid="crew-preview"><PageView page={crewPage} book={book} scale={previewScale} style={{ boxShadow: '0 2px 10px #0004' }} /></div>
        </figure>
        <div className="tb-crew__pair">
          <figure className="tb-crew__figure">
            <figcaption>Dedication{active ? `: ${active.name}'s copy` : ' (shared copy)'}</figcaption>
            <div data-testid="dedication-preview"><PageView page={dedication} book={book} scale={previewScale} style={{ boxShadow: '0 2px 10px #0004' }} /></div>
          </figure>
          {active && (
            <figure className="tb-crew__figure">
              <figcaption>Their cover</figcaption>
              {copyCover
                ? <div data-testid="copy-cover-preview"><PageView page={copyCover} book={book} scale={previewScale} style={{ boxShadow: '0 2px 10px #0004' }} /></div>
                : <div data-testid="copy-cover-placeholder" className="tb-crew__placeholder" style={{ width: book.trim.w * previewScale, height: book.trim.h * previewScale }}>Build the book to preview their cover</div>}
            </figure>
          )}
        </div>
        {crew.length > 0 && (
          <label className="tb-crew__check">
            <input type="checkbox" checked={book.copyNameOnCover !== false} onChange={(e) => apply(setCopyNameOnCover(e.target.checked))} />
            <span>Put each friend&apos;s name on their cover</span>
          </label>
        )}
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
      <label className="tb-crew__label">Name
        <input className="tb-input" value={text} aria-invalid={empty} onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) onCommit(e.target.value.trim()) }}
          onBlur={() => setText(empty ? value : text.trim())} />
      </label>
      {empty && <span role="alert" className="tb-crew__error">Name is required</span>}
    </>
  )
}

const AVATAR = 56 // px; keep in step with .tb-crew__avatar

/** The chosen face as shown on the crew page: the crop, cover-fitted, in a circle. */
function FaceAvatar({ photoId, crop, name }: { photoId?: string; crop?: Box; name: string }) {
  const src = usePhotoUrl(photoId ?? '')
  const [nat, setNat] = useState<{ url: string; w: number; h: number } | null>(null)
  const url = photoId && src.state === 'ready' ? src.value : null
  const fit = url && nat?.url === url ? coverFit(crop ?? { x: 0, y: 0, w: 1, h: 1 }, nat, { w: AVATAR, h: AVATAR }) : null
  return (
    <div aria-hidden className="tb-crew__avatar">
      {!url && <span className="tb-crew__initial">{(name.trim().charAt(0) || '?').toUpperCase()}</span>}
      {url && (
        <img data-testid="avatar-img" src={url} alt="" draggable={false}
          onLoad={(e) => setNat({ url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={{ position: 'absolute', maxWidth: 'none', visibility: fit ? 'visible' : 'hidden', ...(fit ?? {}) }} />
      )}
    </div>
  )
}
