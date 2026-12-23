// The app as usual but for a mark in it, to have releases that follow one another: TB_VARIANT names it. The mark is in
// the page's words, in every part that is loaded late, and in a file of public/. "broken" is a release that can't start.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mergeConfig, type Plugin } from 'vite'
import base from '../../vite.config'

const variant = process.env.TB_VARIANT!
const publicDir = join(mkdtempSync(join(tmpdir(), 'tb-public-')), 'public')
cpSync('public', publicDir, { recursive: true })
const list = `${publicDir}/stickers/index.json`
writeFileSync(list, readFileSync(list, 'utf8').replace('"Snow-capped mountain"', `"Snow-capped mountain ${variant}"`))

const mark = (): Plugin => ({
  name: 'variant',
  transform(code, id) {
    if (id.endsWith('/ui/StartScreen.tsx')) return code.replace('printable diary book', `printable diary book, ${variant}`)
    if (variant === 'broken' && id.endsWith('/src/main.tsx')) return `throw new Error('This release does not start')\n${code}`
    if (/\/src\/(platform\/(heic|share|exportDeps|thumbs\.worker|export\.worker|pdfjsWorker)|core\/pdf\/export)\.ts$/.test(id)) return `${code}\nconsole.debug('variant ${variant}')`
  },
})
export default mergeConfig(base, { publicDir, worker: { format: 'es', plugins: () => [mark()] }, plugins: [mark()] })
