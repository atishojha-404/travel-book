// The one line that says a book is only in the browser. Workspace decides when it is there, only as a screen opens, so
// that it never moves a page someone is working on; for the same reason it stays, as tall, once a copy was downloaded.
import { useLayoutEffect, useRef } from 'react'
import { HardDriveDownload, X } from 'lucide-react'
import { clock } from '../core/backup'
import { Button, IconButton } from './kit'
import { useBook } from './useBook'

export function BackupLine({ downloadedAt, onClose }: { /** When a copy was downloaded since the line came. */ downloadedAt: string | null; onClose(): void }) {
  const { saveProject, projectState, saveState } = useBook()
  const el = useRef<HTMLDivElement>(null)
  const height = useRef(0)
  useLayoutEffect(() => { height.current = Math.max(height.current, el.current?.offsetHeight ?? 0) })
  const text = downloadedAt
    ? `A copy was downloaded at ${clock(new Date(downloadedAt))}. Put it in your photo folder as travelbook.json, and the app opens it with the photos.`
    : saveState === 'error'
      ? "This book couldn't be kept in your browser. Press Save to download a copy."
      : "This book is kept in your browser, which can clear it if you don't come back for a while. Press Save to download a copy."
  return (
    <div ref={el} data-testid="backup-line" className="tb-backup" style={{ minHeight: height.current || undefined }}>
      <HardDriveDownload className="tb-icon tb-backup__icon" aria-hidden="true" />
      <p role="status" className="tb-backup__text">{text}</p>
      <Button size="sm" aria-label="Save a copy of this book" disabled={projectState === 'saving'} onClick={() => void saveProject()}>Save</Button>
      <IconButton size="sm" label="Close this message" icon={<X />} onClick={onClose} />
    </div>
  )
}
