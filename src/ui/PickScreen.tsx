// Pick screen: the trip's photos by day, auto-picked ones outlined; click to toggle. Photos with no date come after
// them, to be put on a day (see PhotoDates), then the videos, dimmed (they are not used in the book). Also the per-day
// pick target, camera clock corrections and the Build / Rebuild button.
import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { BookOpen, Check, ChevronDown, FileArchive, FolderOpen, GalleryHorizontalEnd, ImagePlus, UserPlus } from 'lucide-react'
import { shortDate } from '../core/dates'
import { applyLook } from '../core/bookLook'
import { formatOffset, groupByDay, parseOffset, type MediaItem } from '../core/media'
import type { Book } from '../core/model'
import { homeTrimmed } from '../core/layout/routeMap'
import { decidePhotos, howItStands } from '../core/choose'
import { setCameraOffset, setKeepHome } from '../core/ops'
import type { Features } from '../core/score'
import { cameraLabel, personOf } from '../core/whose'
import { useArrangement } from './arrangement'
import { ChooseView, SEEN_MS } from './ChooseView'
import { Badge, Button } from './kit'
import { chosenLook, FROM_FILE, FROM_FILE_LABEL, useSavedLooks } from './LooksDialog'
import { PageSizeSetting } from './PageSizeSetting'
import { PeopleRow, isShown, type Shown } from './PeopleRow'
import { DateBar, DateMark, DATE_WORDS, DatesStrip, usePhotoDates } from './PhotoDates'
import { PhotoGrid, PhotoThumb, type GridSection } from './PhotoGrid'
import { guardPress } from './pressGuard'
import { useBook } from './useBook'

export const PICKS_PER_DAY = 8
export const MIN_PER_DAY = 2
export const MAX_PER_DAY = 15

/** 'YYYY-MM-DD' -> '5 Nov 2024' (split, never parsed, so the viewer's timezone never shifts the day). */
export const formatDay = shortDate

interface Cell { id: string; label: string; item?: MediaItem; undated?: true; reason?: string }

const VIDEO = 'Video: not used in the book — add a QR code to link to it instead'

interface Props {
  items: MediaItem[]
  /** Photos that another version stands in for, offered apart. */
  others?: MediaItem[]
  videos: string[]
  /** What was measured of each photo; complete once not busy. */
  features?: Map<string, Features>
  perDay: number
  onPerDay(n: number): void
  onBuild(): void
  /** The user chose another page size (the Workspace decides whether that needs a rebuild). */
  onTrim(trim: Book['trim']): void
  hasPages: boolean
  /** Thumbnails/features still arriving: re-picking and building wait for them. */
  busy: boolean
  /** Some picks were changed by hand before the book noted that. */
  oldPicks?: boolean
  /** Chooses more photos, for a trip whose photos were chosen. */
  onAddPhotos?(): void
  /** The same from the file chooser, where that is another one. */
  onAddFiles?(): void
  /** The same from zips. */
  onAddZip?(): void
  /** Adds a friend's photos to a trip folder, or says whose a folder in it is; from the button that is given. */
  onAddSomeone?(): void
  someoneButton?: RefObject<HTMLButtonElement | null>
}

const NONE = new Map<string, Features>()
const NO_ITEMS: MediaItem[] = []

/** Its words may take three lines on a narrow phone. */
const OTHERS_H = 84

export function PickScreen({ items, others: allOthers = NO_ITEMS, videos: allVideos, features = NONE, perDay, onPerDay, onBuild, onTrim, hasPages, busy, oldPicks, onAddPhotos, onAddFiles, onAddZip, onAddSomeone, someoneButton }: Props) {
  const { book, apply } = useBook()
  const picked = useMemo(() => new Set(book.picks), [book.picks])
  const days = useMemo(() => groupByDay(items, book.cameraOffsetsMin), [items, book.cameraOffsetsMin])

  // Whose photos are shown; what is counted, chosen and built is always all of them.
  const { folders } = book
  const [wanted, setShown] = useState<Shown>(null)
  const paths = useMemo(() => [...items, ...allOthers].map((i) => i.relPath), [items, allOthers])
  const shown = wanted !== null && (wanted === '' ? folders && paths.some((p) => isShown('', p, folders)) : folders?.some((f) => f.path === wanted)) ? wanted : null
  const shownDays = useMemo(() => (shown === null ? days : days.map((d) => ({ ...d, items: d.items.filter((i) => isShown(shown, i.relPath, folders)) })).filter((d) => d.items.length)), [days, shown, folders])
  const whose = (relPath: string) => personOf(relPath, folders)?.name

  const dates = usePhotoDates(items, shownDays)
  const { allSelected, selectAll } = dates

  const sections = useMemo<GridSection<Cell>[]>(() => {
    const out: GridSection<Cell>[] = [], others = allOthers.filter((i) => isShown(shown, i.relPath, folders)), videos = allVideos.filter((v) => isShown(shown, v, folders))
    for (const d of shownDays) {
      const undated = d.date === 'undated'
      const cells = d.items.map<Cell>((it) => ({ id: it.id, label: it.relPath, item: it, ...(undated ? { undated } : {}) }))
      const n = undated ? 0 : d.items.filter((it) => picked.has(it.id)).length
      out.push({
        key: d.date, items: cells,
        header: undated ? (
          <div className="tb-pick__undated">
            <h3 className="tb-pick__day"><span className="tb-pick__day-title">No date</span> <Badge>{cells.length} not used</Badge></h3>
            <Button size="sm" variant="ghost" onClick={() => selectAll()}>{allSelected ? 'Select none' : 'Select all'}</Button>
          </div>
        ) : (
          <h3 className="tb-pick__day">
            <span className="tb-pick__day-title">{`Day ${d.day} · ${formatDay(d.date)}`}</span>{' '}
            <Badge tone={n === 0 ? 'neutral' : 'success'}>{`${n}/${cells.length} picked`}</Badge>
          </h3>
        ),
      })
    }
    if (others.length) {
      out.push({
        key: 'others', items: others.map<Cell>((it) => ({ id: it.id, label: it.relPath, item: it })), headerH: OTHERS_H,
        header: (
          <div className="tb-pick__others">
            <h3 className="tb-pick__day"><span className="tb-pick__day-title">Other versions</span> <Badge>{others.length} not used</Badge></h3>
            <p>Used instead is the copy edited in Google Photos, or the same photo. Press one to use it too.</p>
          </div>
        ),
      })
    }
    if (videos.length) {
      out.push({
        key: 'videos', items: videos.map<Cell>((v) => ({ id: `video:${v}`, label: v, reason: VIDEO })),
        header: <h3 className="tb-pick__day"><span className="tb-pick__day-title">Videos</span> <Badge>{videos.length} not used</Badge> <span className="tb-why">To link to one, add a QR code</span></h3>,
      })
    }
    return out
  }, [shownDays, allOthers, allVideos, shown, folders, picked, allSelected, dates.selected]) // eslint-disable-line react-hooks/exhaustive-deps

  const { size, sideways } = useArrangement()
  const phone = size === 'small'
  const screen = useRef<HTMLDivElement>(null)
  const pickable = useMemo(() => new Set(days.filter((d) => d.date !== 'undated').flatMap((d) => d.items.map((i) => i.id))), [days])
  const pickedCount = book.picks.filter((id) => pickable.has(id)).length
  const [choosing, setChoosing] = useState(false)
  const chooseButton = useRef<HTMLButtonElement>(null)
  /** When that view was closed: the second press of a quick double one is not for the photo that comes under it. */
  const chosenAt = useRef(-Infinity)
  const stands = useMemo(() => howItStands(days, book), [days, book.photos, book.picks]) // eslint-disable-line react-hooks/exhaustive-deps
  const cameras = useMemo(() => [...new Set(items.map((i) => i.camera).filter((c): c is string => !!c))].sort((a, b) => cameraLabel(a, folders).localeCompare(cameraLabel(b, folders))), [items, folders])

  // Rebuilding asks first, and "Replace my layout" comes where "Rebuild layout" was: not before a double press is over.
  const buildFromThere = () => { if (hasPages) setTimeout(onBuild, SEEN_MS); else onBuild() }

  function toggle(id: string, e: MouseEvent) {
    if (performance.now() - chosenAt.current < SEEN_MS) return
    const item = picked.has(id) && items.find((i) => i.id === id)
    // It goes to those without a date, and another photo takes its place under the finger.
    if (item && dates.unpicked(item)) guardPress(e, { keyTwice: true })
    apply(decidePhotos(new Map([[id, !picked.has(id)]])), { choice: true })
  }

  const renderCell = (c: Cell) => {
    if (c.undated) return renderUndated(c)
    const on = !c.reason && picked.has(c.id)
    const from = c.item?.dated && DATE_WORDS[c.item.dated.from], name = whose(c.label)
    const tile = (
      <button type="button" aria-pressed={c.reason ? undefined : on} disabled={!!c.reason}
        aria-label={c.reason ? `${c.label}${name ? `, from ${name}` : ''} (${c.reason.split(':')[0].toLowerCase()})` : `${c.label}${name ? `, from ${name}` : ''}${from ? `, ${from.toLowerCase()}` : ''}${on ? ', picked' : ', not picked'}`}
        title={c.reason ?? `${c.label}${name || from ? '.' : ''}${name ? ` From ${name}.` : ''}${from ? ` ${from}.` : ''}`} onClick={(e) => toggle(c.id, e)}
        className={`tb-pick__tile${on ? ' is-picked' : ''}${c.reason ? ' is-unusable' : ''}`}>
        <span className="tb-pick__media">
          {c.item ? <PhotoThumb id={c.id} alt={c.label} /> : <span className="tb-pick__name">{c.label}</span>}
        </span>
        {c.reason && <span className="tb-pick__tag">{c.reason.split(':')[0]}</span>}
        {on && <span aria-hidden="true" className="tb-pick__check"><Check className="tb-icon" strokeWidth={3} /></span>}
      </button>
    )
    if (!from) return tile
    return <div className={`tb-pick__cell${dates.selected.has(c.id) ? ' is-selected' : ''}`}>{tile}<DateMark item={c.item!} dates={dates} /></div>
  }

  /** A photo without a day: pressing it selects it, to be put on one. */
  const renderUndated = (c: Cell) => {
    const on = dates.selected.has(c.id), named = c.item?.nameDay, name = whose(c.label)
    return (
      <button type="button" data-date-tile={c.id} tabIndex={c.id === dates.active ? 0 : -1} aria-pressed={on}
        aria-label={`${c.label}${name ? `, from ${name}` : ''}, no date${named ? `, ${c.item?.dayFrom ? 'Google Photos' : 'its name'} says ${formatDay(named)}` : ''}`}
        title={`${c.label}.${name ? ` From ${name}.` : ''} No date${named ? `, but ${c.item?.dayFrom ? 'Google Photos' : 'its name'} says ${formatDay(named)}` : ''}.`}
        onClick={(e) => dates.press(c.id, e)} onKeyDown={(e) => dates.onKeyDown(c.id, e)} onKeyUp={dates.onKeyUp}
        className={`tb-pick__tile tb-pick__tile--undated${on ? ' is-selected' : ''}`}>
        <span className="tb-pick__media"><PhotoThumb id={c.id} alt="" /></span>
        <span className="tb-pick__tag">{named ? `${formatDay(named)}?` : 'No date'}</span>
        {on && <span aria-hidden="true" className="tb-pick__check"><Check className="tb-icon" strokeWidth={3} /></span>}
      </button>
    )
  }

  // "Cancel" of what a rebuild asks gets the focus at once: a second Enter would answer it unread.
  const build = <Button variant="primary" icon={<BookOpen className="tb-icon" />} className="tb-pick__build" onClick={(e) => { guardPress(e, { keyTwice: true }); onBuild() }} disabled={busy || pickedCount === 0}>{hasPages ? 'Rebuild layout' : 'Build book'}</Button>
  return (
    <div data-testid="pick-screen" ref={screen} className="tb-pick">
      <div className="tb-card tb-pick__bar">
        <Badge tone="accent"><span data-testid="pick-count">{pickedCount} of {pickable.size} photos picked</span></Badge>
        <label className="tb-pick__perday">
          Photos per day
          <input type="range" className="tb-range" min={MIN_PER_DAY} max={MAX_PER_DAY} value={perDay} disabled={busy} onChange={(e) => onPerDay(Number(e.target.value))} />
          <output>{perDay}</output>
        </label>
        <span className="tb-hint tb-pick__note">Moving the slider re-picks the best photos of each day. Photos you kept, skipped or tapped yourself stay as they are.
          {oldPicks && " Picks changed by hand in an earlier version of the app can't be told from the app's own, and may be replaced."}</span>
        <div className="tb-pick__end">
          {!hasPages && <StartFromLook />}
          {!phone && build}
        </div>
      </div>
      {hasPages && <p className="tb-hint tb-pick__rebuild">Pick changes reach the book when you rebuild the layout, which replaces your page edits and regenerates the crew page&apos;s names and faces from the crew list.</p>}
      <div className="tb-pick__choose">
        <Button ref={chooseButton} icon={<GalleryHorizontalEnd className="tb-icon" />} onClick={() => setChoosing(true)} disabled={busy || stands.days === 0}>
          {!book.choosing ? 'Go through photos one by one' : stands.left ? `Go on choosing (${stands.left} left)` : 'Look again at your choices'}
        </Button>
        <span className="tb-hint">Keep or skip each, large on the screen. Stop any time.</span>
      </div>
      <div className="tb-pick__panels">
        <details className="tb-card tb-pick__panel" open={!phone}>
          <summary>Book settings<ChevronDown className="tb-icon tb-pick__chevron" aria-hidden="true" /></summary>
          <PageSizeSetting trim={book.trim} onChange={onTrim} disabled={busy} />
          {hasPages && <p className="tb-hint">Changing the page size lays the pages out again (you are asked first).</p>}
          <HomeSetting items={items} disabled={busy} />
        </details>
        {cameras.length > 0 && (
          <details className="tb-card tb-pick__panel">
            <summary>Camera clocks ({cameras.length})<ChevronDown className="tb-icon tb-pick__chevron" aria-hidden="true" /></summary>
            <p className="tb-hint">If a camera&apos;s clock was off, enter the correction as hours:minutes (for example +1:30 or -0:45); photos are regrouped by the corrected time.</p>
            {cameras.map((c) => <ClockField key={c} camera={c} />)}
          </details>
        )}
      </div>
      {(onAddPhotos || onAddSomeone) && <div className="tb-pick__more">{onAddPhotos && <Button size="sm" icon={<ImagePlus />} onClick={onAddPhotos}>Add photos</Button>}{onAddFiles && <Button size="sm" icon={<FolderOpen />} onClick={onAddFiles}>Add from files</Button>}{onAddZip && <Button size="sm" icon={<FileArchive />} onClick={onAddZip}>Add from a zip</Button>}{onAddSomeone && <Button size="sm" ref={someoneButton} icon={<UserPlus />} onClick={onAddSomeone} disabled={busy}>Add someone&apos;s photos</Button>}</div>}
      {folders && <PeopleRow folders={folders} paths={paths} shown={shown} onShow={setShown} onNames={onAddSomeone} busy={busy} />}
      <DatesStrip dates={dates} />
      <PhotoGrid label="Trip photos" sections={sections} itemKey={(c) => c.id} renderItem={renderCell} pinned={dates.active} colsRef={dates.cols}
        {...(phone ? { columns: sideways ? 6 : 3, scrollWith: screen } : {})} />
      {/* In reach wherever the photos are scrolled to, unless a day is being chosen there. */}
      {phone && dates.selected.size === 0 && <div className="tb-pick__foot">{build}</div>}
      <DateBar dates={dates} days={days} />
      {choosing && <ChooseView days={days} features={features} hasPages={hasPages} onBuild={buildFromThere} onClose={() => { chosenAt.current = performance.now(); setChoosing(false) }} onDates={dates.start} returnFocusTo={chooseButton} />}
    </div>
  )
}

/** Whether the maps leave home off; shown only when that changes this trip's route, ticked or not. */
function HomeSetting({ items, disabled }: { items: MediaItem[]; disabled: boolean }) {
  const { book, apply } = useBook()
  // homeTrimmed reads only the picks, the camera clocks and the photos' places.
  const home = useMemo(() => homeTrimmed(book, items), [book.picks, book.cameraOffsetsMin, book.photos, items]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!home) return null
  const place = home.place ?? 'home'
  return (
    <div className="tb-pick__home">
      <label className="tb-pick__field">
        <input type="checkbox" aria-describedby="tb-home-hint" checked={!book.keepHome} disabled={disabled} onChange={(e) => apply(setKeepHome(!e.target.checked))} />
        <span>Leave {place} off the maps at the start and end</span>
      </label>
      <p id="tb-home-hint" className="tb-hint">For when {place} is where you live. Untick it if you stayed there on the trip.</p>
      {book.pages.length > 0 && <p className="tb-hint">Maps already in the book change when you rebuild the layout.</p>}
    </div>
  )
}

/**
 * Before the first build: start from a saved look or another book's look. Everything is applied, page size and
 * margins too (they are still only settings), and no version is kept (there are no pages to lose). With no saved
 * looks (or a store that fails) only the file is offered, as a plain button.
 */
function StartFromLook() {
  const { apply } = useBook()
  const { looks, loaded } = useSavedLooks()
  const [choice, setChoice] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const current = choice !== null && (choice === FROM_FILE || looks.some((l) => l.id === choice)) ? choice : looks[0]?.id ?? FROM_FILE

  async function use(key: string) {
    setMessage('')
    const c = await chosenLook(key, looks)
    if (!c) return
    if ('message' in c) { setMessage(c.message); return }
    apply(applyLook(c.look, { pageSize: true }))
    setMessage(`Using "${c.name}".`)
  }

  return (
    <div className="tb-pick__look">
      {!loaded ? null : looks.length === 0 ? (
        <Button size="sm" onClick={() => void use(FROM_FILE)}>Use the look of another book…</Button>
      ) : (
        <>
          <label className="tb-pick__field">Start from a look:
            <select className="tb-select" value={current} onChange={(e) => setChoice(e.target.value)}>
              {looks.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              <option value={FROM_FILE}>{FROM_FILE_LABEL}</option>
            </select>
          </label>
          <Button size="sm" onClick={() => void use(current)}>Use it</Button>
        </>
      )}
      <span className="tb-hint" role="status">{message}</span>
    </div>
  )
}

function ClockField({ camera }: { camera: string }) {
  const { book, apply } = useBook()
  const stored = book.cameraOffsetsMin[camera] ?? 0, label = cameraLabel(camera, book.folders)
  const [text, setText] = useState(formatOffset(stored))
  const [bad, setBad] = useState(false)
  useEffect(() => { setText(formatOffset(stored)); setBad(false) }, [stored])
  function commit() {
    const m = parseOffset(text)
    if (m === null) { setBad(true); return }
    setBad(false)
    apply(setCameraOffset(camera, m))
    setText(formatOffset(m))
  }
  return (
    <div className="tb-row tb-pick__clock">
      <label className="tb-pick__field">{label}{' '}
        <input className="tb-input tb-pick__short" aria-label={`Clock offset for ${label}`} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') commit() }} aria-invalid={bad} />
      </label>
      {bad && <span role="alert" className="tb-pick__error">Use hours:minutes, like +1:30 or -0:45</span>}
    </div>
  )
}
