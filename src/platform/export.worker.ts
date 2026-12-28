// Export photo decoding off the main thread: a 12 MP HEIC takes 1–2 s to decode. One job at a time, so at
// most one full-resolution bitmap exists.
import { encodeWindow, type ExportImageJob, type ExportImageResult } from './exportImage'

self.onmessage = async (e: MessageEvent<ExportImageJob>) => {
  const { jobId, file, kind, crop, target, quality, filter, brighten } = e.data
  let msg: ExportImageResult
  try {
    msg = { jobId, bytes: await encodeWindow(file, kind, crop, target, quality, filter, brighten) }
  } catch (err) {
    msg = { jobId, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) }
  }
  ;(self as unknown as Worker).postMessage(msg, msg.bytes ? [msg.bytes.buffer] : [])
}
// It has started (latePart.ts).
;(self as unknown as Worker).postMessage('started')
