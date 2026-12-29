// The Versions dialog beside Save: the earlier versions of this book kept in the browser, and (in a writable folder)
// the earlier travelbook.json copies in the trip folder's versions/. Restore keeps the current book as a version
// first, then puts the chosen one back as one undo step, relinked to the folder's photos as they are now.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { MediaItem } from '../core/media'
import type { Book } from '../core/model'
import { relink, sharesPhotos, withPhotos } from '../core/serialize'
import { moveNames, putNames } from '../core/whose'
import type { TripFolder } from '../platform/folder'
import { readProjectText } from '../platform/project'
import {
  deleteAllVersions, deleteVersion, folderNameOf, listVersions, pagesText, reasonText, sameTrip, VERSION_LIMITS, versionTime,
  type Belongs, type Version,
} from '../platform/versions'
import { ConfirmDialog } from './ConfirmDialog'
import { Button, Modal } from './kit'
import type { RelinkInfo } from './RelinkSummary'
import { useBook } from './useBook'

export interface VersionsDeps {
  listVersions(folderName: string, belongs: Belongs): Promise<Version[]>
  deleteVersion(v: Version): Promise<void>
  deleteAllVersions(folderName: string, belongs: Belongs): Promise<void>
}
const DEFAULT_DEPS: VersionsDeps = { listVersions, deleteVersion, deleteAllVersions }

interface Props {
  folder: TripFolder | null
  folderKey: string
  /** As they were scanned. */
  items: MediaItem[]
  onClose(): void
  /** After a restore: what was relinked or is missing, or null when every photo was found where it was. */
  onRestored(info: RelinkInfo | null): void
  deps?: VersionsDeps
}

type FolderCopy = { name: string; when: string } & ({ ok: true; book: Book; skipped: string[] } | { ok: false })
type Restoring = { when: string; book: Book; skipped?: string[] }

const FULL = "The browser's storage is full, so new versions can't be kept. Delete some versions to make room."
const EMPTY = 'No earlier versions yet. One is kept before big changes and every 10 minutes while you edit.'

/** `travelbook 2026-12-21 094100.json` → its local time as `21 Dec, 09:41`. */
function fileTime(name: string): string {
  const m = /(\d{4})-(\d{2})-(\d{2}) (\d{2})(\d{2})(\d{2})/.exec(name)
  if (!m) return name
  const [, y, mo, d, h, mi, s] = m.map(Number)
  return versionTime(new Date(y, mo - 1, d, h, mi, s).toISOString())
}

async function readFolderCopies(folder: TripFolder): Promise<FolderCopy[]> {
  const names = await folder.listVersionFiles()
  return Promise.all(names.map(async (name): Promise<FolderCopy> => {
    const when = fileTime(name)
    try {
      const text = await folder.readText(`versions/${name}`)
      const r = text === null ? null : readProjectText(text)
      return r?.kind === 'ok' ? { name, when, ok: true, book: r.project.book, skipped: r.project.skipped } : { name, when, ok: false }
    } catch {
      return { name, when, ok: false }
    }
  }))
}

/** A failure's own words (an Error's or DOMException's message), else the value as text. */
const reasonOf = (e: unknown): string =>
  e && typeof e === 'object' && 'message' in e && typeof e.message === 'string' && e.message ? e.message : String(e)

export function VersionsDialog({ folder, folderKey, items, onClose, onRestored, deps = DEFAULT_DEPS }: Props) {
  const { apply, keepVersion, versionsFull, book } = useBook()
  const folderName = folderNameOf(folderKey)
  // The rule the limits count by (sameTrip), so every version that counts can be seen and deleted here. A book with
  // no photos never shares photos with the folder; its versions are still this folder's own.
  const { photos } = book
  const belongs = useCallback<Belongs>(
    (b, v) => sameTrip({ folderKey: v.folderKey, photos: b.photos }, { folderKey, photos }) || sharesPhotos(b, items),
    [folderKey, photos, items])
  const depsRef = useRef(deps)
  depsRef.current = deps
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])

  const [versions, setVersions] = useState<Version[] | null>(null)
  const reload = useCallback(async () => {
    try {
      const vs = await depsRef.current.listVersions(folderName, belongs)
      if (live.current) setVersions(vs)
    } catch (e) {
      console.warn('Could not list earlier versions', e)
      if (live.current) setVersions([])
    }
  }, [folderName, belongs])
  useEffect(() => { void reload() }, [reload])

  // Folder copies: only a writable folder keeps them; a failure to list shows no section.
  const [copies, setCopies] = useState<FolderCopy[] | null>(null)
  const canWrite = !!folder?.canWrite
  useEffect(() => {
    if (!folder || !canWrite) return
    readFolderCopies(folder).then((c) => { if (live.current) setCopies(c) }, (e) => console.warn('Could not list the saved copies', e))
  }, [folder, canWrite])

  const [restoring, setRestoring] = useState<Restoring | null>(null)
  const [askDeleteAll, setAskDeleteAll] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  function restore() {
    const r = restoring
    setRestoring(null)
    if (!r) return
    // Not awaited: the provider's queue has already taken the current book, and a slow store must not hold this up.
    void keepVersion('before-restore')
    const linked = relink(r.book, items)
    // Whose photos are whose is a fact of the trip: the names there are now stay, also in an older version.
    const { folders } = book, moved = moveNames(linked.book, linked.relinked, items)
    const lost = moved.lost.filter((name) => folders?.some((f) => f.name === name))
    const restored = withPhotos(putNames(folders, items)(moved.book), items)
    apply(() => restored, { restored: true })
    const skipped = r.skipped ?? []
    const any = linked.relinked.length || linked.missing.length || linked.ambiguous.length || linked.changed.length || skipped.length || lost.length
    onRestored(any ? { relinked: linked.relinked, missing: linked.missing, ambiguous: linked.ambiguous, changed: linked.changed, skipped, lost } : null)
    onClose()
  }

  function deleteFailed(e: unknown) {
    console.warn('Could not delete the version', e)
    if (live.current) setMessage(`Couldn't delete the version: ${reasonOf(e)}`)
  }

  async function remove(v: Version) {
    setMessage(null)
    try { await depsRef.current.deleteVersion(v) } catch (e) { deleteFailed(e) }
    await reload()
  }

  async function removeAll() {
    setAskDeleteAll(false)
    setMessage(null)
    try { await depsRef.current.deleteAllVersions(folderName, belongs) } catch (e) { deleteFailed(e) }
    await reload()
  }

  async function saveNamed() {
    setSaving(true)
    setMessage(null)
    const label = name.trim()
    const r = await keepVersion('named', label || undefined)
    if (!live.current) return
    setSaving(false)
    if (r.refused) setMessage(r.refused)
    else if (r.stored) setName('')
    else if (!r.full) setMessage('The version could not be saved.') // when full, FULL says so
    await reload()
  }

  return (
    <>
      <Modal label="Earlier versions" className="tb-versions" data-testid="versions-dialog" onClose={onClose}>
        <h2>Earlier versions</h2>
        {versions === null ? <p className="tb-hint">Loading…</p> : versions.length === 0 ? <p className="tb-hint">{EMPTY}</p> : (
          <ul className="tb-versions__list">
            {versions.map((v) => {
              const when = versionTime(v.savedAt)
              return (
                <li key={v.id} data-testid="version-row" className="tb-versions__row">
                  <span className="tb-versions__when">{when}</span>
                  <span className="tb-versions__what">{reasonText(v) || 'Saved by you'}</span>
                  <span className="tb-versions__pages">{pagesText(v.pages)}</span>
                  <span className="tb-versions__buttons">
                    <Button size="sm" onClick={() => setRestoring({ when, book: v.book })}>Restore</Button>
                    <Button size="sm" variant="ghost" onClick={() => void remove(v)}>Delete</Button>
                  </span>
                </li>
              )
            })}
          </ul>
        )}

        <div className="tb-versions__save">
          <label className="tb-versions__name">Name (optional)
            <input className="tb-input" value={name} maxLength={VERSION_LIMITS.nameMax} onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !saving) void saveNamed() }} />
          </label>
          <Button onClick={() => void saveNamed()} disabled={saving}>Save a version now</Button>
        </div>
        {versionsFull && <p role="alert" className="tb-versions__message">{FULL}</p>}
        {message && <p role="alert" className="tb-versions__message">{message}</p>}

        {copies && copies.length > 0 && (
          <section aria-labelledby="tb-versions-folder" className="tb-versions__folder">
            <h3 id="tb-versions-folder">Saved in the trip folder</h3>
            <ul className="tb-versions__list">
              {copies.map((c) => (
                <li key={c.name} data-testid="folder-version-row" className="tb-versions__row">
                  <span className="tb-versions__when">{c.when}</span>
                  {c.ok ? (
                    <>
                      <span className="tb-versions__what">Saved copy</span>
                      <span className="tb-versions__pages">{pagesText(c.book.pages.length)}</span>
                      <span className="tb-versions__buttons">
                        <Button size="sm" onClick={() => setRestoring({ when: c.when, book: c.book, skipped: c.skipped })}>Restore</Button>
                      </span>
                    </>
                  ) : <span className="tb-versions__what tb-versions__bad">Can't be read</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="tb-dialog-actions">
          {versions && versions.length > 0 && <Button variant="danger" onClick={() => setAskDeleteAll(true)}>Delete all versions</Button>}
          <Button onClick={onClose}>Close</Button>
        </div>
      </Modal>
      {restoring && (
        <ConfirmDialog title="Restore this version?" confirmLabel="Restore" onCancel={() => setRestoring(null)} onConfirm={restore}
          message={`Restore the version from ${restoring.when}? Your current book is kept as a version first.`} />
      )}
      {askDeleteAll && (
        <ConfirmDialog title="Delete all versions?" confirmLabel="Delete all" onCancel={() => setAskDeleteAll(false)} onConfirm={() => void removeAll()}
          message="Delete all versions of this book? This can't be undone." />
      )}
    </>
  )
}
