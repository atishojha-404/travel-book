// The laptop's editor toolbar: turning pages, adding things, pages, Book style, guides and the print preview.
import { Bandage, Check, ChevronLeft, ChevronRight, FileMinus2, FilePlus2, ImagePlus, LayoutGrid, Magnet, NotebookPen, Palette, PenLine, Printer, QrCode, Ruler, Sparkles, Stamp, Ticket, TriangleAlert, Type } from 'lucide-react'
import { useRef, type RefObject } from 'react'
import { Button, IconButton } from '../kit'
import { deleteHint, type EditorActions, type EditorView } from './actions'
import { guardPress } from '../pressGuard'
import { MenuButton } from './MenuButton'

interface Props {
  actions: EditorActions
  view: EditorView
  drawButton: RefObject<HTMLButtonElement | null>
}

export function EditorToolbar({ actions, view, drawButton }: Props) {
  const writeButton = useRef<HTMLButtonElement>(null)
  const { target, targetNo, day, drawing, printPreview } = view
  return (
    <div role="toolbar" aria-label="Editor" className="tb-editor__bar">
      <div role="group" aria-label="Spreads" className="tb-editor__group">
        <IconButton size="sm" label={view.show === 'one' ? 'Previous page' : 'Previous spread'} icon={<ChevronLeft />} onClick={() => actions.go(-1)} disabled={!view.canGoBack} />
        <span data-testid="spread-label" className="tb-editor__spread">{view.label} {view.place && <span className="tb-muted">· {view.place[0]}/{view.place[1]}</span>}</span>
        <IconButton size="sm" label={view.show === 'one' ? 'Next page' : 'Next spread'} icon={<ChevronRight />} onClick={() => actions.go(1)} disabled={!view.canGoOn} />
      </div>
      <div role="group" aria-label="Add to the page" className="tb-editor__group">
        <Button size="sm" variant="ghost" icon={<Type />} onClick={actions.addText}>Add text</Button>
        <Button size="sm" variant="ghost" icon={<Stamp />} onClick={actions.addStamp}>Add stamp</Button>
        <Button size="sm" variant="ghost" icon={<QrCode />} onClick={(e) => actions.addQr(e.currentTarget)}
          title="Add a code that opens a link, such as a video or an album">Add QR code</Button>
        <MenuButton buttonRef={writeButton} label="Write" icon={<NotebookPen />} disabled={day === undefined}
          title={day === undefined ? "Go to a day's pages to write about it" : undefined} onOpen={actions.stopDrawing}
          items={view.writeItems} onChoose={(key) => actions.write(key, writeButton.current)} />
        <MenuButton label="Add piece" icon={<Ticket />} onOpen={() => { actions.stopDrawing(); actions.preparePieces() }}
          items={view.pieceItems} onChoose={actions.addPiece} />
        <Button size="sm" variant="ghost" icon={<Bandage />} onClick={actions.addTape}>Add tape</Button>
        <Button ref={drawButton} size="sm" variant="ghost" icon={<PenLine />} aria-pressed={drawing} onClick={actions.toggleDraw}
          title="Draw on the page with the mouse, a finger or a pen">Draw</Button>
        <Button size="sm" variant="ghost" icon={<ImagePlus />} onClick={(e) => actions.addPhoto(e.currentTarget)} disabled={!target}
          title={target ? `Add a photo to page ${targetNo}` : undefined}>Add photo</Button>
        {day === undefined && <span className="tb-why">Write: Go to a day&apos;s pages to write about it</span>}
      </div>
      <div role="group" aria-label="Pages" className="tb-editor__group">
        <Button size="sm" variant="ghost" icon={<LayoutGrid />} onClick={(e) => { guardPress(e); actions.allPages(e.currentTarget) }} title="See the whole book, and move or copy pages">All pages</Button>
        <Button size="sm" variant="ghost" icon={<FilePlus2 />} onClick={actions.addPage} title="Add a blank page after these pages">Add page</Button>
        <MenuButton label="Special page" icon={<Sparkles />} title="Add a ready-made page after these pages" onOpen={actions.stopDrawing}
          items={view.specialItems} onChoose={actions.addSpecial} />
        <Button size="sm" variant="ghost" icon={<FileMinus2 />} disabled={view.fixed} onClick={actions.askDeletePage} title={deleteHint(view)}>Delete page</Button>
        {view.fixed && <span className="tb-why">{deleteHint(view)}</span>}
      </div>
      <div className="tb-editor__group">
        <Button size="sm" variant="ghost" icon={<Palette />} onClick={(e) => actions.bookStyle(e.currentTarget)}>Book style</Button>
      </div>
      <div className="tb-editor__group">
        <label className="tb-editor__toggle">
          <input type="checkbox" checked={view.guides} onChange={(e) => actions.setGuides(e.target.checked)} />
          <Ruler aria-hidden="true" className="tb-icon" /> Guides
        </label>
        <label className="tb-editor__toggle" title="While you drag, things catch on each other's edges and middles. Hold Ctrl or Alt to move freely.">
          <input type="checkbox" checked={view.lineUp} onChange={(e) => actions.setLineUp(e.target.checked)} />
          <Magnet aria-hidden="true" className="tb-icon" /> Line up
        </label>
      </div>
      <div className="tb-editor__group">
        <Button size="sm" variant="ghost" icon={<Printer />} aria-pressed={printPreview} onClick={() => actions.setPrintPreview(!printPreview)}>How it will print</Button>
        {printPreview && <span className="tb-muted">Roughly how it will look on paper</span>}
      </div>
      <SaveState state={view.saveState} />
    </div>
  )
}

/** Whether the browser has the latest changes. */
export const SaveState = ({ state }: { state: EditorView['saveState'] }) => (
  <span data-testid="save-status" data-state={state} className="tb-editor__save">
    {state === 'saved' ? <><Check aria-hidden="true" className="tb-icon" />Autosaved in this browser</>
      : state === 'error' ? <><TriangleAlert aria-hidden="true" className="tb-icon" />Autosave failed</>
      : 'Saving in this browser…'}
  </span>
)
