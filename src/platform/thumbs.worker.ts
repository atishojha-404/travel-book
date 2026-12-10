/// <reference lib="webworker" />
import { makeThumb } from './thumbnail'
import type { ThumbJob, ThumbResult } from './thumbs'

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = async (e: MessageEvent<ThumbJob>) => {
  const { jobId, item, file } = e.data
  let msg: ThumbResult
  try {
    msg = { jobId, thumb: await makeThumb(item, file) }
  } catch (err) {
    const x = err instanceof Error ? err : new Error(String(err))
    msg = { jobId, error: { name: x.name, message: x.message } }
  }
  ctx.postMessage(msg)
}
