// The screens of an open trip: Pick -> Crew <-> Edit, as tabs once there is a book. Lives inside a
// BookProvider and owns what spans screens: the per-day pick target, auto-picking when the
// thumbnails finish, and (re)building the layout.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { autoLayout } from '../core/layout/diary'
import type { MediaItem } from '../core/media'
import { setPicks } from '../core/ops'
import { pickPhotos, type Features } from '../core/score'
import { AssetContext, type AssetSource } from './assets'
import { ConfirmDialog } from './ConfirmDialog'
import { CrewScreen } from './CrewScreen'
import { Editor } from './Editor/Editor'
import { PICKS_PER_DAY, PickScreen } from './PickScreen'
import { useBook } from './useBook'

type Tab = 'pick' | 'crew' | 'edit'

interface Props {
  assets: AssetSource
  items: MediaItem[]
  videos: string[]
  /** Per-photo score features; filled in as thumbnails arrive. */
  features: Map<string, Features>
  phase: 'scanning' | 'thumbnails' | 'done'
  /** Pick for the user once the thumbnails are done (a new book, not a continued one). */
  autoPick: boolean
  onChangeFolder(): void
  status: ReactNode
}

export function Workspace({ assets, items, videos, features, phase, autoPick, onChangeFolder, status }: Props) {
  const { book, apply } = useBook()
  const hasPages = book.pages.length > 0
  const [tab, setTab] = useState<Tab>(hasPages ? 'edit' : 'pick')
  const [perDay, setPerDay] = useState(PICKS_PER_DAY)
  const [spread, setSpread] = useState(0)
  const [confirmRebuild, setConfirmRebuild] = useState(false)
  const busy = phase !== 'done'

  const rePick = (n: number) =>
    apply(setPicks(pickPhotos(items, features, book.cameraOffsetsMin, n)), { mergeKey: 'repick' })

  const picked = useRef(false)
  useEffect(() => {
    if (!autoPick || phase !== 'done' || picked.current) return
    picked.current = true
    rePick(perDay)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  function build() {
    apply((b) => autoLayout(b, items))
    setSpread(0)
    setConfirmRebuild(false)
    setTab('edit')
  }

  const tabButton = (t: Tab, label: string, disabled = false) => (
    <button type="button" key={t} disabled={disabled} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}
      title={disabled ? 'Build the book first' : undefined}
      style={{ padding: '4px 14px', fontWeight: tab === t ? 700 : 400, borderBottom: tab === t ? '3px solid var(--accent)' : '3px solid transparent', borderRadius: 0, background: 'none', border: 'none', cursor: disabled ? 'not-allowed' : 'pointer', color: 'inherit', fontSize: 15 }}>
      {label}
    </button>
  )

  return (
    <AssetContext.Provider value={assets}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100svh', minHeight: 480, textAlign: 'left' }}>
        <nav aria-label="Screens" style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderBottom: '1px solid var(--border)' }}>
          <strong style={{ marginRight: 12 }}>Travel Book</strong>
          {tabButton('pick', 'Pick')}
          {tabButton('crew', 'Crew')}
          {tabButton('edit', 'Edit', !hasPages)}
          <button type="button" onClick={onChangeFolder} style={{ marginLeft: 'auto', fontSize: 14 }}>Change folder</button>
        </nav>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {tab === 'pick' && (
            <PickScreen items={items} videos={videos} perDay={perDay} busy={busy} hasPages={hasPages} status={status}
              onPerDay={(n) => { setPerDay(n); rePick(n) }}
              onBuild={() => (hasPages ? setConfirmRebuild(true) : build())} />
          )}
          {tab === 'crew' && <CrewScreen items={items} />}
          {tab === 'edit' && hasPages && <Editor assets={assets} initialSpread={spread} onSpreadChange={setSpread} />}
        </div>
        {confirmRebuild && (
          <ConfirmDialog title="Rebuild the layout?" confirmLabel="Replace my layout" onCancel={() => setConfirmRebuild(false)} onConfirm={build}
            message="This replaces your page layout: the pages are laid out again from the picked photos and your edits on them are lost. The crew, title and picks stay. You can undo it from the editor." />
        )}
      </div>
    </AssetContext.Provider>
  )
}
