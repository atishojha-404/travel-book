// Drawing many small things a few per frame, nearest first. A job stays until it is said to be done: whatever is thrown on
// the way, the others go on and this one is tried again.

/** Asked for again this long (ms) after it was asked for and didn't come, a little longer each time, and so many times in all. */
const AGAIN_MS = 250
export const TRIES = 5
/** At most, and at first, so many in a frame; fewer while frames take longer than SLOW_MS. */
const MOST = 12, FIRST = 4, SLOW_MS = 24

export interface DrawJob { index(): number; draw(): void }
interface Waiting extends DrawJob { tries: number; next: number }

export class DrawQueue {
  /** The place in the middle of what is seen. */
  middle = 0
  private readonly waiting = new Map<object, Waiting>()
  private frame = 0
  private many = FIRST
  /** When the frame before was, if it drew something. */
  private before: number | null = null

  add(key: object, job: DrawJob) { this.waiting.set(key, { ...job, tries: 0, next: 0 }); this.ask() }
  /** Drawn, or no longer there. */
  done(key: object) { this.waiting.delete(key) }

  private ask() { this.frame ||= requestAnimationFrame(this.run) }
  private run = (now: number) => {
    this.frame = 0
    try {
      if (this.before !== null) this.many = now - this.before > SLOW_MS ? Math.max(1, this.many >> 1) : Math.min(MOST, this.many + 1)
      this.before = null
      const due = [...this.waiting].filter(([, j]) => j.next <= now).sort(([, a], [, b]) => a.tries - b.tries || Math.abs(a.index() - this.middle) - Math.abs(b.index() - this.middle))
      for (const [key, job] of due.slice(0, this.many)) {
        if (++job.tries > TRIES) { this.waiting.delete(key); continue }
        job.next = now + AGAIN_MS * job.tries
        this.before = now
        try { job.draw() } catch (e) { console.error(e) }
      }
    } finally {
      if (this.waiting.size) this.ask()
    }
  }
}
