// Releases of the app, and a web server like GitHub's to put them on one after the other: files are cached for ten
// minutes, a new release takes the old one's files away, and connections fail at will.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.png': 'image/png', '.gz': 'application/gzip', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.webmanifest': 'application/manifest+json' }

/** Builds a release, unless it is there already. `base` as in vite.config.ts. */
export async function build(dir: string, variant: string, base: string, withdraw = false): Promise<string> {
  if (existsSync(`${dir}/done`)) return `${dir}/site`
  await promisify(execFile)('npx', ['vite', 'build', '-c', 'tests/e2e/offline.vite.config.ts', '--outDir', `${dir}/site`, '--emptyOutDir'],
    { env: { ...process.env, NODE_ENV: 'production', TB_VARIANT: variant, VITE_BASE: base, WITHDRAW_OFFLINE: withdraw ? '1' : '' }, maxBuffer: 1e8 })
  writeFileSync(`${dir}/done`, '')
  return `${dir}/site`
}

export class Site {
  /** The release served now. */
  dir = ''
  /** No connection is answered. */
  down = false
  /** Paths below the app asked for, since last emptied. */
  asked: string[] = []
  /** Changes an answer: its new text, 'fail' for a broken connection, 'hang' for none at all, 'missing' for a 404, or as it is. */
  meddle: (path: string, n: number) => string | undefined = () => undefined
  private base: string
  private server: Server
  constructor(base: string) {
    this.base = base
    this.server = createServer((q, r) => {
      const path = decodeURIComponent(new URL(q.url!, 'http://x').pathname)
      if (this.down) { q.socket.destroy(); return }
      const send = (code: number, type: string, body: string | Buffer) => { r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'max-age=600' }); r.end(body) }
      if (path.startsWith('/other-site/')) { send(200, path.endsWith('.js') ? TYPES['.js'] : TYPES['.html'], path.endsWith('.js') ? '' : '<h1>Another site</h1>'); return }
      if (!path.startsWith(this.base)) { send(404, 'text/plain', ''); return }
      const name = path.slice(this.base.length)
      this.asked.push(name)
      const change = this.meddle(name, this.asked.length)
      if (change === 'fail') { q.socket.destroy(); return }
      if (change === 'hang') return
      if (change === 'missing') { send(404, 'text/plain', 'not found'); return }
      const file = join(this.dir, name || 'index.html')
      if (name.includes('..') || !existsSync(file) || !extname(file)) { send(404, 'text/plain', 'not found'); return }
      send(200, change?.startsWith('<h1>') ? TYPES['.html'] : TYPES[extname(file)] ?? 'application/octet-stream', change ?? readFileSync(file))
    })
  }
  async start(): Promise<this> { await new Promise<void>((ok) => this.server.listen(0, 'localhost', ok)); return this }
  get origin(): string { return `http://localhost:${(this.server.address() as AddressInfo).port}` }
  get url(): string { return this.origin + this.base }
  stop(): Promise<void> { this.server.closeAllConnections(); return new Promise((ok) => this.server.close(() => ok())) }
}
