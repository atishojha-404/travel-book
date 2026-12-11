// Generates the two paper textures the book can use (public/papers/*.jpg). Deterministic: fixed
// feTurbulence seeds, so re-running gives the same pictures. Run with `npm run make-papers`.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { PAPER_SIZE, ROSE } from './paper-constants.ts'

const W = PAPER_SIZE
const H = PAPER_SIZE
const K = W / 1050 // the washes were tuned at 1050 px; frequencies and sizes scale down/up with it
const OUT = fileURLToPath(new URL('../public/papers/', import.meta.url))

/** A blurred noise wash tinted `rgb`, its alpha = noise^contrast scaled to `max`. */
function wash(id: string, seed: number, freq: string, rgb: [number, number, number], max: number, bias: number): string {
  const [r, g, b] = rgb.map((v) => v / 255)
  return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="${freq.split(' ').map((f) => +f / K).join(' ')}" numOctaves="3" seed="${seed}" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${max * 2} 0 0 0 ${-bias * max * 2}"/>
  </filter>
  <rect width="${W}" height="${H}" filter="url(#${id})"/>`
}

const grain = (seed: number, alpha: number) => `<filter id="g${seed}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${seed}"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0.45  0 0 0 0 0.38  0 0 0 0 0.3  0 0 0 ${alpha * 2} ${-alpha * 0.8}"/>
  </filter>
  <rect width="${W}" height="${H}" filter="url(#g${seed})"/>`

const watercolour = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="#f3ead8"/>
  ${wash('blue', 11, '0.0028 0.0021', [120, 170, 205], 0.55, 0.5)}
  ${wash('green', 23, '0.0033 0.0026', [130, 185, 160], 0.5, 0.52)}
  ${wash('sand', 37, '0.0024 0.0030', [222, 190, 140], 0.55, 0.45)}
  ${grain(5, 0.07)}
</svg>`

// Contours: a smooth noise field quantised so only one narrow level in each step is opaque.
const levels = Array.from({ length: 240 }, (_, i) => (i % 16 === 0 ? 1 : 0)).join(' ')
const cx = ROSE.cx * W, cy = ROSE.cy * H, R = ROSE.r * W * 0.42 // the N label and points reach out to ROSE.r
const compass = `<g transform="translate(${cx} ${cy})" fill="none" stroke="#8a6a45" stroke-opacity="0.6" stroke-width="${2 * K}">
    <circle r="${R}"/><circle r="${R - 9 * K}" stroke-width="${K}"/>
    <path d="M0 ${-R - 22 * K} L${11 * K} 0 L0 ${R + 22 * K} L${-11 * K} 0 Z" fill="#8a6a45" fill-opacity="0.35"/>
    <path d="M${-R - 22 * K} 0 L0 ${-11 * K} L${R + 22 * K} 0 L0 ${11 * K} Z" fill="#8a6a45" fill-opacity="0.2"/>
    <path d="M${-44 * K} ${-44 * K} L${44 * K} ${44 * K} M${44 * K} ${-44 * K} L${-44 * K} ${44 * K}" stroke-width="${K}"/>
    <text x="0" y="${-R - 30 * K}" text-anchor="middle" font-family="serif" font-size="${26 * K}" fill="#8a6a45" fill-opacity="0.75" stroke="none">N</text>
  </g>`
const map = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="#efe2c6"/>
  ${wash('age', 61, '0.0035 0.0028', [200, 165, 110], 0.4, 0.5)}
  <filter id="contours" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="${0.0032 / K} ${0.0042 / K}" numOctaves="2" seed="77" result="n"/>
    <feColorMatrix in="n" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 1" result="r0"/>
    <feGaussianBlur in="r0" stdDeviation="${3 * K}" result="r"/>
    <feComponentTransfer in="r" result="q"><feFuncR type="discrete" tableValues="${levels}"/></feComponentTransfer>
    <feColorMatrix in="q" type="matrix" values="0 0 0 0 0.54  0 0 0 0 0.4  0 0 0 0 0.26  0.2 0 0 0 0"/>
  </filter>
  <rect width="${W}" height="${H}" filter="url(#contours)"/>
  ${grain(9, 0.06)}
  ${compass}
</svg>`

async function render(name: string, svg: string): Promise<void> {
  const jpg = await sharp(Buffer.from(svg)).flatten({ background: '#f3ead8' }).jpeg({ quality: 78 }).toBuffer()
  writeFileSync(`${OUT}${name}.jpg`, jpg)
  console.log(`${name}.jpg  ${(jpg.length / 1024).toFixed(0)} KB`)
}

await render('watercolour', watercolour)
await render('map', map)
