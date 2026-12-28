/// <reference lib="webworker" />
import { makePicture, makeThumb } from './thumbnail'
import type { ThumbJob, ThumbResult } from './thumbs'

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = async (e: MessageEvent<ThumbJob>) => {
  const { jobId, item, file, edge } = e.data
  let msg: ThumbResult
  try {
    msg = { jobId, made: edge ? await makePicture(item, file, edge) : await makeThumb(item, file) }
  } catch (err) {
    const x = err instanceof Error ? err : new Error(String(err))
    msg = { jobId, error: { name: x.name, message: x.message } }
  }
  ctx.postMessage(msg)
}
// It has started (latePart.ts).
ctx.postMessage('started')
