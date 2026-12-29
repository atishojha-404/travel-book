// A made-up drive behind the browser's file handles. `before` is called ahead of each step, and may throw as a drive does
// that is full or was pulled out, or change something as another program would.
export type Step = 'dir' | 'makeDir' | 'list' | 'look' | 'make' | 'read' | 'open' | 'write' | 'close' | 'remove'
interface FileNode { data: Blob; open: boolean }
interface DirNode { dirs: Map<string, DirNode>; files: Map<string, FileNode> }
const no = (name: string) => new DOMException(name, name)

export class Disk {
  root: DirNode = { dirs: new Map(), files: new Map() }
  before: (step: Step, path: string) => void | Promise<void> = () => {}
  /** Whether upper and lower case are one, as on Windows and macOS. */
  folds: boolean
  room = Infinity
  /** Whether names come back with their accents taken apart, and are found written either way, as on some drives. */
  apart = false
  modes: unknown[] = []
  constructor(files: Record<string, string> = {}, folds = false) { this.folds = folds; for (const [p, d] of Object.entries(files)) this.put(p, d) }

  private key<T>(m: Map<string, T>, name: string): string | undefined {
    if (m.has(name)) return name
    const like = (s: string) => { const t = this.apart ? s.normalize('NFC') : s; return this.folds ? t.toLowerCase() : t }
    return this.folds || this.apart ? [...m.keys()].find((k) => like(k) === like(name)) : undefined
  }
  /** As another program does it. */
  put(path: string, data: string) {
    const segs = path.split('/'), name = segs.pop()!
    let d = this.root
    for (const s of segs) { const k = this.key(d.dirs, s) ?? s; if (!d.dirs.has(k)) d.dirs.set(k, { dirs: new Map(), files: new Map() }); d = d.dirs.get(k)! }
    const k = this.key(d.files, name) ?? name, was = d.files.get(k)
    if (was) was.data = new Blob([data]); else d.files.set(k, { data: new Blob([data]), open: false })
  }
  async all(d = this.root, at = ''): Promise<Record<string, string>> {
    const out: Record<string, string> = {}
    for (const [n, f] of d.files) out[at + n] = await f.data.text()
    for (const [n, x] of d.dirs) Object.assign(out, await this.all(x, `${at}${n}/`))
    return out
  }
  dirs(d = this.root, at = ''): string[] { return [...d.dirs].flatMap(([n, x]) => [at + n, ...this.dirs(x, `${at}${n}/`)]) }

  handle(name = 'Goa 2024'): FileSystemDirectoryHandle { return this.dirHandle(this.root, name, '') as unknown as FileSystemDirectoryHandle }

  private dirHandle(d: DirNode, name: string, at: string): object {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const disk = this
    return {
      kind: 'directory', name, node: d,
      async *values() {
        await disk.before('list', at)
        const told = (n: string) => (disk.apart ? n.normalize('NFD') : n)
        for (const [n, f] of [...d.files]) yield disk.fileHandle(f, told(n), at + n)
        for (const [n, x] of [...d.dirs]) yield disk.dirHandle(x, told(n), `${at}${n}/`)
      },
      async getDirectoryHandle(n: string, { create = false } = {}) {
        await disk.before(create ? 'makeDir' : 'dir', at + n)
        if (disk.key(d.files, n) !== undefined) throw no('TypeMismatchError')
        const k = disk.key(d.dirs, n)
        if (k === undefined && !create) throw no('NotFoundError')
        if (k === undefined) d.dirs.set(n, { dirs: new Map(), files: new Map() })
        return disk.dirHandle(d.dirs.get(k ?? n)!, n, `${at}${n}/`)
      },
      async getFileHandle(n: string, { create = false } = {}) {
        await disk.before(create ? 'make' : 'look', at + n)
        if (disk.key(d.dirs, n) !== undefined) throw no('TypeMismatchError')
        const k = disk.key(d.files, n)
        if (k === undefined && !create) throw no('NotFoundError')
        if (k === undefined) d.files.set(n, { data: new Blob([]), open: false })
        return disk.fileHandle(d.files.get(k ?? n)!, n, at + n)
      },
      async removeEntry(n: string) {
        await disk.before('remove', at + n)
        const f = disk.key(d.files, n), x = disk.key(d.dirs, n)
        if (f !== undefined) { if (d.files.get(f)!.open) throw no('NoModificationAllowedError'); d.files.delete(f); return }
        if (x === undefined) throw no('NotFoundError')
        const { dirs, files } = d.dirs.get(x)!
        if (dirs.size || files.size) throw no('InvalidModificationError')
        d.dirs.delete(x)
      },
      async isSameEntry(o: { node: DirNode }) { return o.node === d },
      async resolve(o: { node: DirNode }): Promise<string[] | null> {
        const find = (x: DirNode): string[] | null => {
          if (x === o.node) return []
          for (const [n, y] of x.dirs) { const r = find(y); if (r) return [n, ...r] }
          return null
        }
        return find(d)
      },
    }
  }
  private fileHandle(f: FileNode, name: string, path: string): object {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const disk = this
    return {
      kind: 'file', name,
      async getFile() { await disk.before('read', path); return new File([f.data], name) },
      async createWritable(o: { mode?: string }) {
        await disk.before('open', path)
        disk.modes.push(o?.mode)
        if (f.open) throw no('NoModificationAllowedError')
        f.open = true
        const got: BlobPart[] = []
        return {
          async write(b: ArrayBuffer) {
            await disk.before('write', path)
            if ((disk.room -= b.byteLength) < 0) { disk.room += b.byteLength; throw no('QuotaExceededError') }
            got.push(b)
          },
          // Closing puts all in place at once, or nothing.
          async close() { try { await disk.before('close', path); f.data = new Blob(got) } finally { f.open = false } },
          async abort() { f.open = false },
        }
      },
    }
  }
}
