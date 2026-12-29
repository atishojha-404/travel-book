// Said over a book whose trip was deleted in another tab: there is no going on with it, but the book itself is still
// here and can be downloaded.
import { useEffect, useState } from 'react'
import { watchTrip } from '../platform/tripGone'
import { Button, Callout, Modal } from './kit'
import { useBook } from './useBook'

/** Whether the open trip, by its key, was deleted meanwhile; null watches none. */
export function useTripGone(key: string | null): boolean {
  const [gone, setGone] = useState<string | null>(null)
  useEffect(() => (key === null ? undefined : watchTrip(key, () => setGone(key))), [key])
  return key !== null && gone === key
}

export function TripGoneDialog({ name, onLeave }: { name: string; onLeave(): void }) {
  const { book, projectState, projectError, saveProject } = useBook()
  const saved = projectState === 'saved'
  return (
    <Modal labelledBy="trip-gone-title" onClose={() => {}}>
      <h2 id="trip-gone-title">&quot;{name}&quot; was deleted</h2>
      <p>This trip was deleted in another tab or window, or cleared by the browser. Its photos, its book and earlier versions are no longer in this browser. Nothing you change here is kept. Your own photos stay where they are.</p>
      <p role="status" style={{ marginTop: 'var(--tb-space-3)' }}>{saved ? 'The book was downloaded as travelbook.json.' : 'You can still download the book as it is now, as a file called travelbook.json.'} Put it in a folder with your own photos on a computer, and the app opens it with them.
        {book.userStickers.length > 0 && ' Stickers you uploaded are gone, and missing from it.'}</p>
      {projectError && <Callout tone="error">The book could not be downloaded: {projectError}</Callout>}
      <div className="tb-dialog-actions">
        <Button onClick={onLeave}>{saved ? 'Your trips' : 'Leave without the book'}</Button>
        <Button variant={saved ? 'secondary' : 'primary'} disabled={projectState === 'saving'} onClick={() => void saveProject()}>{saved ? 'Download it again' : 'Download the book'}</Button>
      </div>
    </Modal>
  )
}
