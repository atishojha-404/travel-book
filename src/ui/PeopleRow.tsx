// Whose photos are shown on Pick: everyone's, one person's, or those nobody's name is on. There only when someone is named.
import type { PersonFolder } from '../core/model'
import { count } from '../core/progress'
import { personOf } from '../core/whose'
import { Button } from './kit'

/** Everyone, the path of a person's folder, or '' for the photos without a name. */
export type Shown = string | null

/** Whether a photo is among those shown. */
export const isShown = (shown: Shown, relPath: string, folders?: readonly PersonFolder[]): boolean => shown === null || (personOf(relPath, folders)?.path ?? '') === shown

export function PeopleRow({ folders, paths, shown, onShow, onNames, busy }: {
  folders: readonly PersonFolder[]
  /** Of all photos. */
  paths: readonly string[]
  shown: Shown
  onShow(s: Shown): void
  /** To where names are given, changed and taken away. */
  onNames?(from: HTMLElement): void
  busy?: boolean
}) {
  const n = new Map<string, number>()
  for (const p of paths) { const path = personOf(p, folders)?.path ?? ''; n.set(path, (n.get(path) ?? 0) + 1) }
  const choice = (key: Shown, label: string, photos: number) => (
    <button key={key ?? '*'} type="button" className="tb-people__one" aria-pressed={shown === key} onClick={() => onShow(key)}>
      <span className="tb-people__name">{label}</span> <span className="tb-people__count">{count(photos)}</span>
    </button>
  )
  return (
    <div className="tb-people" role="group" aria-label="Whose photos to show" data-testid="people">
      {choice(null, 'Everyone', paths.length)}
      {folders.map((f) => choice(f.path, f.name, n.get(f.path) ?? 0))}
      {(n.get('') ?? 0) > 0 && choice('', 'No name', n.get('')!)}
      {onNames && <Button size="sm" variant="ghost" onClick={(e) => onNames(e.currentTarget)} disabled={busy}>Change names</Button>}
    </div>
  )
}
