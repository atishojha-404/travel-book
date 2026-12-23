// The build's part in opening without internet. Three things, all in a build only:
//
//  - The folders of public/ (fonts, stickers, ...) are served under names that change with their contents, as Vite does
//    with its own files. So an address always means the same bytes, and windows on two versions never get each other's.
//  - The page gets the build's version, which is made from the hashes of all files.
//  - sw.js is written, with the version and the list of files in it: a new build is a new sw.js, and that is how browsers
//    find out. Its name must never change, and it must never go away: browsers that have it would keep the old one.
//
// WITHDRAW_OFFLINE=1 makes a build that takes the worker, and all it keeps, away from everyone who visits.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { build, type Plugin, type ResolvedConfig } from 'vite'
import type { Release, ReleaseFile } from '../src/offline/release.ts'

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
/** What web servers pack for the way. */
const PACKED = /\.(html|js|css|svg|json|txt|md|ttf|wasm|webmanifest)$/
const VERSION_META = 'travel-book-version'

function walk(dir: string, below = ''): string[] {
  return readdirSync(`${dir}/${below}`).sort().flatMap((name) => {
    const path = below + name
    return statSync(`${dir}/${path}`).isDirectory() ? walk(dir, `${path}/`) : [path]
  })
}

/** Folder of public/ → its name in the build. */
export function publicFolders(dir: string): Record<string, string> {
  const folders = readdirSync(dir).sort().filter((n) => statSync(`${dir}/${n}`).isDirectory())
  const odd = folders.find((f) => !/^[a-z]+$/.test(f))
  if (odd) throw new Error(`public/${odd}: the worker only knows folders with small letters for a name`)
  return Object.fromEntries(folders.map((f) => [f, `${f}-${sha256(walk(`${dir}/${f}`).map((p) => `${p} ${sha256(readFileSync(`${dir}/${f}/${p}`))}`).join('\n')).slice(0, 8)}`]))
}

/** Every file of a build but the worker. The page comes under the address it is opened at. */
export function listFiles(dir: string): ReleaseFile[] {
  return walk(dir).filter((p) => p !== 'sw.js').map((path): ReleaseFile => {
    if (!/^[\w./~-]+$/.test(path)) throw new Error(`${path}: a name that is written differently in an address`)
    const data = readFileSync(`${dir}/${path}`)
    return [path === 'index.html' ? '' : path, PACKED.test(path) ? Math.min(data.length, gzipSync(data).length) : data.length, sha256(data),
      // Some servers send a .gz as a packed file, and the browser unpacks it.
      ...(path.endsWith('.gz') ? [sha256(gunzipSync(data))] : [])]
  }).sort((a, b) => (a[0] < b[0] ? -1 : 1))
}

export const versionOf = (files: ReleaseFile[]): string => sha256(files.map(([p, , ...h]) => `${p} ${h.join(' ')}`).join('\n')).slice(0, 16)

export function offlineRelease(withdrawn = !!process.env.WITHDRAW_OFFLINE): Plugin {
  let config: ResolvedConfig, folders: Record<string, string> = {}
  return {
    name: 'travel-book-offline',
    apply: 'build',
    config(user) {
      const dir = user.publicDir || 'public'
      folders = existsSync(dir) ? publicFolders(dir) : {}
      return {
        define: { __PUBLIC_FOLDERS__: JSON.stringify(folders) },
        build: { copyPublicDir: false }, // below, under the new names
        experimental: {
          renderBuiltUrl(filename, { type, hostType }) {
            const [folder] = filename.split('/')
            if (type !== 'public' || !folders[folder]) return undefined
            if (hostType !== 'css') throw new Error(`${filename}: use publicUrl() for files of public/`)
            return `../${folders[folder]}${filename.slice(folder.length)}` // from assets/
          },
        },
      }
    },
    configResolved(c) { config = c },
    transformIndexHtml: () => [{ tag: 'meta', attrs: { name: VERSION_META, content: withdrawn ? 'withdrawn' : '' }, injectTo: 'head' }],
    async writeBundle({ dir }) {
      const out = dir!
      for (const name of readdirSync(config.publicDir)) cpSync(`${config.publicDir}/${name}`, `${out}/${folders[name] ?? name}`, { recursive: true })
      let release: Release = { version: '', files: [], withdrawn: true }
      if (!withdrawn) {
        const version = versionOf(listFiles(out)), page = readFileSync(`${out}/index.html`, 'utf8')
        const named = page.replace(`name="${VERSION_META}" content=""`, `name="${VERSION_META}" content="${version}"`)
        if (named === page) throw new Error('The page has no place for its version')
        writeFileSync(`${out}/index.html`, named)
        release = { version, files: listFiles(out) }
      }
      // A classic script in one file: not every browser takes a worker made of modules.
      await build({
        configFile: false, publicDir: false, logLevel: 'warn', define: { __RELEASE__: JSON.stringify(release) },
        build: { outDir: out, emptyOutDir: false, minify: false, target: 'es2022',
          lib: { entry: fileURLToPath(new URL('../src/offline/sw.ts', import.meta.url)), formats: ['iife'], name: 'sw', fileName: () => 'sw.js' } },
      })
    },
  }
}
