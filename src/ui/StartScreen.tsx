// The start card: choosing photos or opening a folder, and under it the trips the browser keeps.
import { useRef, useState, type ReactNode } from 'react'
import { FolderOpen, Images, Printer, ShieldCheck, Users } from 'lucide-react'
import { canPickFolder, hasFolderWriteAccess } from '../platform/folder'
import type { DeviceTrip } from '../platform/trips'
import { OPEN_FOLDER, OPEN_READ_ONLY } from './ChangeFolderDialog'
import { CreditsLink } from './CreditsLink'
import { InstallOffer } from './InstallOffer'
import { GOOGLE_PHOTOS, GoogleGuide } from './GoogleGuide'
import { Button, Callout, Card } from './kit'
import { OfflineLine } from './OfflineLine'
import { mainlyTouch } from './touch'
import { TripsList } from './TripsList'
import { useFileDrop } from './useFileDrop'

interface Props {
  error: string | null
  /** It is only a hint: nothing went wrong. */
  mild?: boolean
  /** Both straight from a press: the browser only shows its chooser then. */
  onOpen(readOnly: boolean): void
  onChoosePhotos(): void
  onChooseZip(): void
  /** Files dropped on the page, and the names of folders among them. */
  onDrop(files: File[], folders: string[]): void
  /** An open dialog takes dropped files too. */
  dropInDialog?: boolean
  onContinue(t: DeviceTrip): void
  onAbout?(): void
  /** Comes back from copying that was called off: the focus goes to what began it. */
  focusPhotos?: boolean
  /** The row for choosing a travelbook.json to go with a folder. */
  chooser: ReactNode
  status: ReactNode
}

export function StartScreen({ error, mild, onOpen, onChoosePhotos, onChooseZip, onDrop, dropInDialog, onContinue, onAbout, focusPhotos, chooser, status }: Props) {
  const folders = canPickFolder(), touch = mainlyTouch() || !folders
  const [trips, setTrips] = useState(0)
  const [guide, setGuide] = useState(false)
  const guideButton = useRef<HTMLButtonElement>(null)
  const over = useFileDrop(onDrop, dropInDialog)
  const photosButton = useRef<HTMLButtonElement>(null)
  const photos = <Button key="photos" ref={photosButton} autoFocus={focusPhotos} variant={touch ? 'primary' : 'secondary'} size="lg" icon={<Images />} onClick={onChoosePhotos} className="tb-start__open">Choose photos</Button>
  const folder = folders && <Button key="folder" variant={touch ? 'secondary' : 'primary'} size="lg" icon={<FolderOpen />} onClick={() => onOpen(false)} className="tb-start__open">{OPEN_FOLDER}</Button>
  return (
    <main className="tb-start">
      {/* First: who has a trip here has most often come back for it. */}
      <TripsList onContinue={onContinue} onCount={setTrips} onEmptied={() => photosButton.current?.focus()} />
      <Card className="tb-start__card">
        <h1 className="tb-wordmark tb-start__wordmark">Travel Book</h1>
        <p className="tb-start__tagline">Turn your trip photos into a printable diary book</p>
        {/* A message is where it is looked for: by the buttons that brought it. */}
        {error && <Callout tone={mild ? 'info' : 'error'} role="alert">{error}</Callout>}
        <div className="tb-start__ways">{touch ? [photos, folder] : [folder, photos]}</div>
        <Button variant="ghost" size="sm" ref={guideButton} className="tb-start__google" onClick={() => setGuide(true)}>{GOOGLE_PHOTOS}</Button>
        {hasFolderWriteAccess() && (
          <Button variant="ghost" size="sm" className="tb-start__readonly" onClick={() => onOpen(true)}>{OPEN_READ_ONLY}</Button>
        )}
        {hasFolderWriteAccess() && chooser}
        <ol className="tb-start__steps">
          <li><span className="tb-start__step-icon" aria-hidden="true"><Images /></span>Pick the best photos</li>
          <li><span className="tb-start__step-icon" aria-hidden="true"><Users /></span>Add your crew</li>
          <li><span className="tb-start__step-icon" aria-hidden="true"><Printer /></span>Print the book</li>
        </ol>
        <p className="tb-start__privacy"><ShieldCheck className="tb-icon" aria-hidden="true" /> Your photos never leave this device.</p>
        <OfflineLine />
        {folders && !hasFolderWriteAccess() && (
          <Callout tone="info">
            <p>This browser opens folders read-only; the book will be downloaded instead of saved into the folder.</p>
            <p className="tb-start__choose">Continuing a book you downloaded earlier? Choose its travelbook.json before opening the folder.</p>
            {chooser}
          </Callout>
        )}
        {status}
      </Card>
      <footer className="tb-start__footer">{onAbout && <Button variant="ghost" size="sm" onClick={onAbout}>About Travel Book</Button>}<CreditsLink /></footer>
      <InstallOffer trips={trips} />
      {guide && <GoogleGuide returnFocusTo={guideButton} onClose={() => setGuide(false)} onChooseZip={() => { setGuide(false); onChooseZip() }} onOpenFolder={() => { setGuide(false); onOpen(false) }} />}
      {over && <div className="tb-start__drop" aria-hidden="true">Drop the zip or the photos here</div>}
    </main>
  )
}
