// Thumbnail pipeline: a bounded queue in front of a pool of workers (thumbs.worker.ts).
// Each worker handles one photo at a time, so at most `concurrency` full-size decodes exist.
import type { MediaItem } from '../core/media'
import { UnsupportedImage } from './decode'
import type { Thumb } from './thumbnail'

export type { Thumb } from './thumbnail'

export interface ThumbJob { jobId: number; item: MediaItem; file: File }
export type ThumbResult =
  | { jobId: number; thumb: Thumb; error?: undefined }
  | { jobId: number; error: { name: string; message: string }; thumb?: undefined }

export type ThumbRunner = (item: MediaItem, file: File) => Promise<Thumb>

export class ThumbnailQueue {
  private active = 0
  private waiting: (() => void)[] = []
  private pool: WorkerPool | null = null
  private readonly run: ThumbRunner
  private readonly concurrency: number

  constructor(concurrency = 4, runner?: ThumbRunner) {
    this.concurrency = concurrency
    this.run = runner ?? ((item, file) => (this.pool ??= new WorkerPool(this.concurrency)).run(item, file))
  }

  async enqueue(item: MediaItem, file: () => Promise<File>): Promise<Thumb> {
    if (this.active >= this.concurrency) await new Promise<void>((r) => this.waiting.push(r))
    else this.active++
    try {
      return await this.run(item, await file())
    } finally {
      const next = this.waiting.shift()
      if (next) next() // hand the slot straight over
      else this.active--
    }
  }

  /** Terminates the workers; pending jobs reject. */
  dispose(): void {
    this.pool?.dispose()
    this.pool = null
  }
}

function toError(e: { name: string; message: string }): Error {
  const err = e.name === 'UnsupportedImage' ? new UnsupportedImage(e.message) : new Error(e.message)
  err.name = e.name
  return err
}

class WorkerPool {
  private idle: Worker[] = []
  private all = new Set<Worker>()
  private pending = new Map<number, { resolve: (t: Thumb) => void; reject: (e: Error) => void; worker: Worker }>()
  private nextId = 1
  private readonly size: number

  constructor(size: number) {
    this.size = size
  }

  private spawn(): Worker {
    const w = new Worker(new URL('./thumbs.worker.ts', import.meta.url), { type: 'module', name: 'thumbs' })
    w.onmessage = (e: MessageEvent<ThumbResult>) => {
      const p = this.pending.get(e.data.jobId)
      if (!p) return
      this.pending.delete(e.data.jobId)
      this.idle.push(w)
      if (e.data.error) p.reject(toError(e.data.error))
      else p.resolve(e.data.thumb)
    }
    w.onerror = (e) => {
      // A crashed worker (e.g. out of memory) fails its job and is replaced.
      e.preventDefault()
      for (const [id, p] of this.pending) if (p.worker === w) { this.pending.delete(id); p.reject(new Error(`thumbnail worker failed: ${e.message}`)) }
      w.terminate()
      this.all.delete(w)
      this.idle = this.idle.filter((x) => x !== w)
    }
    this.all.add(w)
    return w
  }

  run(item: MediaItem, file: File): Promise<Thumb> {
    const w = this.idle.pop() ?? (this.all.size < this.size ? this.spawn() : null)
    if (!w) return Promise.reject(new Error('worker pool exhausted')) // the queue never lets this happen
    const jobId = this.nextId++
    return new Promise<Thumb>((resolve, reject) => {
      this.pending.set(jobId, { resolve, reject, worker: w })
      w.postMessage({ jobId, item, file } satisfies ThumbJob)
    })
  }

  dispose(): void {
    for (const w of this.all) w.terminate()
    for (const p of this.pending.values()) p.reject(new Error('thumbnail queue disposed'))
    this.pending.clear()
    this.all.clear()
    this.idle = []
  }
}
