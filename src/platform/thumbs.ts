// Thumbnail pipeline: a bounded queue in front of a pool of workers (thumbs.worker.ts).
// Each worker handles one photo at a time, so at most `concurrency` full-size decodes exist.
import type { MediaItem } from '../core/media'
import { UnsupportedImage } from './decode'
import { startWorker } from './latePart'
import { isMissingPart } from './missingPart'
import type { Thumb } from './thumbnail'
import thumbsWorkerUrl from './thumbs.worker.ts?worker&url'

export type { Thumb } from './thumbnail'

/** With an `edge` it asks for a picture that large instead of a thumbnail. */
export interface ThumbJob { jobId: number; item: MediaItem; file: File; edge?: number }
export type ThumbResult =
  | { jobId: number; made: Thumb | Blob; error?: undefined }
  | { jobId: number; error: { name: string; message: string }; made?: undefined }

export type ThumbRunner = (item: MediaItem, file: File) => Promise<Thumb>
export type PictureRunner = (item: MediaItem, file: File, edge: number) => Promise<Blob>

/**
 * How many photos to decode at once: half the CPU cores (the other half keeps the page responsive), 2 to 6.
 * Each decode holds a full-size image (an iPhone HEIC is ~50 MB as pixels, plus libheif's own memory), so the
 * cap is 3 on machines that report 4 GB of memory or less (navigator.deviceMemory, Chromium only). Phones and tablets
 * do one at a time: iPhones do not report their memory, and end a page that takes too much of it.
 */
export function thumbConcurrency(cores?: number, memoryGb?: number, handheld = false): number {
  if (handheld) return 1
  const n = Math.min(6, Math.max(2, Math.floor((cores || 4) / 2)))
  return memoryGb && memoryGb <= 4 ? Math.min(3, n) : n
}

const defaultConcurrency = (): number => {
  const nav = (typeof navigator === 'undefined' ? {} : navigator) as { hardwareConcurrency?: number; deviceMemory?: number }
  const handheld = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  return thumbConcurrency(nav.hardwareConcurrency, nav.deviceMemory, handheld)
}

export class ThumbnailQueue {
  private active = 0
  private waiting: { resolve: () => void; reject: (e: Error) => void }[] = []
  private disposed = false
  private pool: WorkerPool | null = null
  private readonly run: ThumbRunner
  private readonly draw: PictureRunner
  private readonly concurrency: number

  constructor(concurrency = defaultConcurrency(), runner?: ThumbRunner, draw?: PictureRunner) {
    this.concurrency = concurrency
    const work = (item: MediaItem, file: File, edge?: number) => {
      // Never (re)create workers for a disposed queue: nothing would terminate them.
      if (this.disposed) return Promise.reject(new QueueDisposed())
      return (this.pool ??= new WorkerPool(this.concurrency)).run(item, file, edge)
    }
    this.run = runner ?? ((item, file) => work(item, file) as Promise<Thumb>)
    this.draw = draw ?? ((item, file, edge) => work(item, file, edge) as Promise<Blob>)
  }

  enqueue(item: MediaItem, file: () => Promise<File>): Promise<Thumb> {
    return this.inTurn(file, (f) => this.run(item, f))
  }

  /** The whole photo, upright, at most `edge` px on its long side: in the same queue, so never more full photos at once. */
  picture(item: MediaItem, file: () => Promise<File>, edge: number): Promise<Blob> {
    return this.inTurn(file, (f) => this.draw(item, f, edge))
  }

  private async inTurn<T>(file: () => Promise<File>, work: (f: File) => Promise<T>): Promise<T> {
    if (this.disposed) throw new QueueDisposed()
    if (this.active >= this.concurrency) {
      await new Promise<void>((resolve, reject) => this.waiting.push({ resolve, reject }))
    } else this.active++
    try {
      if (this.disposed) throw new QueueDisposed()
      const f = await file()
      if (this.disposed) throw new QueueDisposed() // disposed while the file was being opened
      return await work(f)
    } finally {
      const next = this.waiting.shift()
      if (next) next.resolve() // hand the slot straight over
      else this.active--
    }
  }

  /** Terminates the workers; running and queued jobs reject, later enqueues reject. */
  dispose(): void {
    this.disposed = true
    for (const w of this.waiting.splice(0)) w.reject(new QueueDisposed())
    this.pool?.dispose()
    this.pool = null
  }
}

export class QueueDisposed extends Error {
  constructor() {
    super('thumbnail queue disposed')
    this.name = 'QueueDisposed'
  }
}

function toError(e: { name: string; message: string }): Error {
  const err = e.name === 'UnsupportedImage' ? new UnsupportedImage(e.message) : new Error(e.message)
  err.name = e.name
  return err
}

/** Long enough for a part that did not come not to have been refused at once, but waited for. */
const WAITED_MS = 5000
/** So long the photos after one that waited for a part in vain are not made to wait for it too. */
const GIVEN_UP_MS = 60_000

class WorkerPool {
  private idle: Worker[] = []
  private all = new Set<Worker>()
  private starting = 0
  private stop = new AbortController()
  private pending = new Map<number, { resolve: (made: Thumb | Blob) => void; reject: (e: Error) => void; worker: Worker }>()
  /** By the kind of photo, as HEIC needs a part of its own. */
  private lacking = new Map<MediaItem['kind'], { error: Error; until: number }>()
  private nextId = 1
  private readonly size: number

  constructor(size: number) {
    this.size = size
  }

  private async spawn(): Promise<Worker> {
    this.starting++
    let w: Worker
    try {
      w = await startWorker(() => new Worker(thumbsWorkerUrl, { type: 'module', name: 'thumbs' }), thumbsWorkerUrl, 'The thumbnail worker', this.stop.signal)
    } catch (e) {
      throw this.stop.signal.aborted ? new Error('thumbnail queue disposed') : e
    } finally { this.starting-- }
    if (this.stop.signal.aborted) { w.terminate(); throw new Error('thumbnail queue disposed') }
    w.onmessage = (e: MessageEvent<ThumbResult>) => {
      const p = this.pending.get(e.data.jobId)
      if (!p) return
      this.pending.delete(e.data.jobId)
      this.idle.push(w)
      if (e.data.error) p.reject(toError(e.data.error))
      else p.resolve(e.data.made)
    }
    w.onerror = (e) => {
      // A crashed worker (e.g. out of memory) fails its job and is replaced.
      e.preventDefault()
      for (const [id, p] of this.pending) if (p.worker === w) { this.pending.delete(id); p.reject(new Error(e.message ? `thumbnail worker failed: ${e.message}` : 'Could not load the thumbnail worker')) }
      w.terminate()
      this.all.delete(w)
      this.idle = this.idle.filter((x) => x !== w)
    }
    this.all.add(w)
    return w
  }

  async run(item: MediaItem, file: File, edge?: number): Promise<Thumb | Blob> {
    const known = this.lacking.get(item.kind), from = Date.now()
    if (known && from < known.until) throw known.error
    try { return await this.work(item, file, edge) } catch (e) {
      if (e instanceof Error && isMissingPart(e.message) && Date.now() - from > WAITED_MS) this.lacking.set(item.kind, { error: e, until: Date.now() + GIVEN_UP_MS })
      throw e
    }
  }

  private async work(item: MediaItem, file: File, edge?: number): Promise<Thumb | Blob> {
    let w = this.idle.pop()
    if (!w) {
      if (this.all.size + this.starting >= this.size) throw new Error('worker pool exhausted') // the queue never lets this happen
      w = await this.spawn()
    }
    const worker = w, jobId = this.nextId++
    return new Promise<Thumb | Blob>((resolve, reject) => {
      this.pending.set(jobId, { resolve, reject, worker })
      worker.postMessage({ jobId, item, file, ...(edge ? { edge } : {}) } satisfies ThumbJob)
    })
  }

  dispose(): void {
    this.stop.abort()
    for (const w of this.all) w.terminate()
    for (const p of this.pending.values()) p.reject(new Error('thumbnail queue disposed'))
    this.pending.clear()
    this.all.clear()
    this.idle = []
  }
}
