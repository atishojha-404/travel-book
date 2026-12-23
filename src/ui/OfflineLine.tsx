// The start screen's quiet line on whether the app opens without internet. Its place is there from the first, as tall
// as the tallest of what it says, so that nothing moves when that changes.
import { useRef } from 'react'
import { CloudOff, Download, HardDriveDownload } from 'lucide-react'
import { offline, useOffline, useOnline } from '../offline/page'
import { Button } from './kit'
import { restart } from './restart'
import { sizeText } from './sizeText'

export function OfflineLine() {
  const { kind, bytes, update } = useOffline()
  const online = useOnline()
  const began = useRef(false)
  if (kind === 'getting') began.current = true
  if (kind === 'off') return null
  const text = update ? 'A new version is ready.'
    : !online ? (kind === 'ready' ? 'No internet. Everything still works.' : kind === 'unknown' ? null : 'No internet. Some parts may not work until it is back.')
      : kind === 'ready' ? 'Ready to use without internet'
        : kind === 'getting' ? 'Getting ready to work without internet…' : null
  // Read out when it is news: not what is so at every visit.
  const news = !!text && (update || !online || (kind === 'ready' && began.current))
  return (
    <div data-testid="offline-line" role="status" aria-live={news ? 'polite' : 'off'} className="tb-start__offline">
      {text && <span>{!update && (online ? <HardDriveDownload className="tb-icon" aria-hidden="true" /> : <CloudOff className="tb-icon" aria-hidden="true" />)}{text}</span>}
      {update && <Button size="sm" onClick={restart}>Use it now</Button>}
      {!text && kind === 'ask' && <Button size="sm" icon={<Download />} onClick={offline.allow}>Keep the app on this device ({sizeText(bytes)})</Button>}
    </div>
  )
}
