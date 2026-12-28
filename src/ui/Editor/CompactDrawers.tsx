// What is in the Add, Page and More drawers of phones and tablets: everything the laptop's toolbar offers.
import { Bandage, ClipboardPaste, FileMinus2, FilePlus2, ImagePlus, LayoutGrid, ListChecks, NotebookPen, PenLine, QrCode, Stamp, Ticket, Type } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Button } from '../kit'
import { guardPress } from '../pressGuard'
import { deleteHint, type EditorActions, type EditorView } from './actions'
import { SaveState } from './EditorToolbar'
import type { MenuItem } from './MenuButton'

interface Props {
  actions: EditorActions
  view: EditorView
  /** Closes the drawer; called before anything that adds to the book or opens a dialog. */
  onDone(): void
  /** The bar's button for this drawer: what a dialog opened from here gives the focus back to. */
  opener: HTMLElement | null
}

const Tile = ({ icon, label, onClick, disabled }: { icon: ReactNode; label: string; onClick(): void; disabled?: boolean }) => (
  <button type="button" className="tb-tile" onClick={onClick} disabled={disabled}>{icon}<span>{label}</span></button>
)

/** A list of things to choose; one that cannot be chosen says why. */
function Choices<K extends string>({ items, onChoose }: { items: MenuItem<K>[]; onChoose(key: K): void }) {
  const id = useId()
  return (
    <ul className="tb-choices">
      {items.map((item, i) => {
        const note = item.disabled || item.hint
        return (
          <li key={item.key}>
            <button type="button" className="tb-choices__btn" aria-disabled={item.disabled ? true : undefined} aria-describedby={note ? `${id}-${i}` : undefined}
              onClick={() => { if (!item.disabled) onChoose(item.key) }}>
              {item.label}
              {note && <span id={`${id}-${i}`} className="tb-menu__reason">{note}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function AddDrawer({ actions, view, onDone, opener, onPaste }: Props & { /** Set once something was copied. */ onPaste?(): void }) {
  const then = (f: () => void) => () => { onDone(); f() }
  return (
    <>
      <div className="tb-tiles">
        <Tile icon={<ImagePlus />} label="Photo" disabled={!view.target} onClick={then(() => opener && actions.addPhoto(opener))} />
        <Tile icon={<Type />} label="Text" onClick={then(actions.addText)} />
        <Tile icon={<Stamp />} label="Stamp" onClick={then(actions.addStamp)} />
        <Tile icon={<Bandage />} label="Tape" onClick={then(actions.addTape)} />
        <Tile icon={<QrCode />} label="QR code" onClick={then(() => opener && actions.addQr(opener))} />
        <Tile icon={<PenLine />} label="Draw" onClick={then(actions.toggleDraw)} />
        {onPaste && <Tile icon={<ClipboardPaste />} label="Paste" onClick={then(onPaste)} />}
      </div>
      <h3 className="tb-editor__section">Travel pieces</h3>
      <div className="tb-tiles">
        {view.pieceItems.map((p) => <Tile key={p.key} icon={<Ticket />} label={p.label} onClick={then(() => { actions.preparePieces(); actions.addPiece(p.key) })} />)}
      </div>
      <h3 className="tb-editor__section"><NotebookPen className="tb-icon" aria-hidden="true" /> Write about this day</h3>
      {view.day === undefined
        ? <p className="tb-hint">Go to a day&apos;s pages to write about it</p>
        : <Choices items={view.writeItems} onChoose={(key) => { onDone(); actions.write(key, opener) }} />}
    </>
  )
}

export function PageDrawer({ actions, view, onDone, opener, onPickSeveral, children }: Props & { onPickSeveral(): void; /** The page's layout and paper. */ children?: ReactNode }) {
  const why = useId()
  return (
    <>
      <div className="tb-row">
        <Button size="sm" icon={<LayoutGrid />} onClick={(e) => { guardPress(e); onDone(); if (opener) actions.allPages(opener) }}>All pages</Button>
        <Button size="sm" icon={<FilePlus2 />} onClick={() => { onDone(); actions.addPage() }}>Add page</Button>
        <Button size="sm" icon={<FileMinus2 />} disabled={view.fixed} aria-describedby={view.fixed ? why : undefined} onClick={actions.askDeletePage}>Delete page {view.targetNo}</Button>
        <Button size="sm" icon={<ListChecks />} onClick={(e) => { guardPress(e); onPickSeveral() }}>Select several</Button>
      </div>
      {view.fixed && <p id={why} className="tb-hint">{deleteHint(view)}</p>}
      {children}
      <h3 className="tb-editor__section">Add a special page</h3>
      <Choices items={view.specialItems} onChoose={(kind) => { onDone(); actions.addSpecial(kind) }} />
    </>
  )
}

export function MoreDrawer({ actions, view, canShowOne }: { actions: EditorActions; view: EditorView; /** One page can be shown at a time here (phones). */ canShowOne: boolean }) {
  const check = (label: string, on: boolean, set: (on: boolean) => void) => (
    <label className="tb-switch"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{label}</label>
  )
  return (
    <>
      {canShowOne && check('Both pages', view.show === 'both', (on) => actions.setShow(on ? 'both' : 'one'))}
      {check('Guides', view.guides, actions.setGuides)}
      {check('Line up while dragging', view.lineUp, actions.setLineUp)}
      {check('How it will print', view.printPreview, actions.setPrintPreview)}
      {view.printPreview && <p className="tb-hint">Roughly how it will look on paper</p>}
      {view.saveState !== 'error' && <SaveState state={view.saveState} />}
    </>
  )
}
