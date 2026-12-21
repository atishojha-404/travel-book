// Saved looks in the UI: the list as the browser store has it (a store that fails reads as none), choosing a look
// (a saved one, or another book's file), and the Manage looks dialog with Rename and Delete.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Look } from '../core/bookLook'
import { deleteLook, listLooks, LOOK_NAME_MAX, lookFromFile, renameLook, type SavedLook } from '../platform/looks'
import { ConfirmDialog } from './ConfirmDialog'
import { Button, Modal } from './kit'
import { pickLookFile } from './LookFilePicker'

/** The choice that reads another book's file instead of a saved look. */
export const FROM_FILE = 'file'
export const FROM_FILE_LABEL = "From another book's file…"

/** A failure's own words (an Error's message), else the value as text. */
export const reasonOf = (e: unknown): string =>
  e && typeof e === 'object' && 'message' in e && typeof e.message === 'string' && e.message ? e.message : String(e)

/** The saved looks, newest first, loaded on mount; `reload` after a change. A failing store gives none. */
export function useSavedLooks(): { looks: SavedLook[]; loaded: boolean; reload(): Promise<void> } {
  const [looks, setLooks] = useState<SavedLook[]>([])
  // False until the first listing has finished (or failed), so callers need not show "no looks" too early.
  const [loaded, setLoaded] = useState(false)
  const live = useRef(true)
  const reload = useCallback(async () => {
    try {
      const ls = await listLooks()
      if (live.current) setLooks(ls)
    } catch (e) {
      console.warn('Could not list the saved looks', e)
      if (live.current) setLooks([])
    }
    if (live.current) setLoaded(true)
  }, [])
  useEffect(() => { live.current = true; void reload(); return () => { live.current = false } }, [reload])
  return { looks, loaded, reload }
}

/**
 * The look a choice stands for: a saved look by id, or (FROM_FILE) another book's file, picked now. null: nothing
 * to do (the pick was cancelled, or the look is gone); `message`: the file was not a Travel Book file.
 */
export async function chosenLook(key: string, looks: SavedLook[]): Promise<{ name: string; look: Look } | { message: string } | null> {
  if (key !== FROM_FILE) {
    const s = looks.find((l) => l.id === key)
    return s ? { name: s.name, look: s.look } : null
  }
  const text = await pickLookFile()
  if (text === null) return null
  const r = lookFromFile(text)
  return r.ok === true ? { name: r.name, look: r.look } : { message: r.message }
}

interface Props {
  looks: SavedLook[]
  /** After a rename or delete, so the list (here and in the panel) follows the store. */
  reload(): Promise<void>
  onClose(): void
  returnFocusTo?: RefObject<HTMLElement | null>
}

export function LooksDialog({ looks, reload, onClose, returnFocusTo }: Props) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [deleting, setDeleting] = useState<SavedLook | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function rename() {
    const r = renaming
    if (!r || !r.name.trim()) return
    setMessage(null)
    try {
      await renameLook(r.id, r.name)
      setRenaming(null)
    } catch (e) {
      setMessage(`Couldn't rename the look: ${reasonOf(e)}`)
    }
    await reload()
  }

  async function remove() {
    const d = deleting
    setDeleting(null)
    if (!d) return
    setMessage(null)
    try { await deleteLook(d.id) } catch (e) { setMessage(`Couldn't delete the look: ${reasonOf(e)}`) }
    await reload()
  }

  return (
    <>
      <Modal label="Saved looks" className="tb-versions tb-looks" onClose={onClose} returnFocusTo={returnFocusTo}>
        <h2>Saved looks</h2>
        {looks.length === 0 ? <p className="tb-hint">No saved looks yet. Save this book&apos;s look under Book style.</p> : (
          <ul className="tb-versions__list">
            {looks.map((l) => (
              <li key={l.id} data-testid={`look-row-${l.id}`} className="tb-versions__row">
                {renaming?.id === l.id ? (
                  <form className="tb-looks__rename" onSubmit={(e) => { e.preventDefault(); void rename() }}>
                    <input className="tb-input" aria-label={`New name for ${l.name}`} value={renaming.name} maxLength={LOOK_NAME_MAX} autoFocus
                      onChange={(e) => setRenaming({ id: l.id, name: e.target.value })} />
                    <Button size="sm" type="submit" disabled={!renaming.name.trim()}>Save</Button>
                    <Button size="sm" variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button>
                  </form>
                ) : (
                  <>
                    <span className="tb-versions__what">{l.name}</span>
                    <span className="tb-versions__buttons">
                      <Button size="sm" onClick={() => setRenaming({ id: l.id, name: l.name })}>Rename</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDeleting(l)}>Delete</Button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {message && <p role="alert" className="tb-versions__message">{message}</p>}
        <div className="tb-dialog-actions">
          <Button onClick={onClose}>Close</Button>
        </div>
      </Modal>
      {deleting && (
        <ConfirmDialog title="Delete this look?" confirmLabel="Delete" onCancel={() => setDeleting(null)} onConfirm={() => void remove()}
          message={`Delete the look "${deleting.name}"? Books that used it keep their look.`} />
      )}
    </>
  )
}
