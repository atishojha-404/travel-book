// Diary theme fonts (public/fonts/, TTF so Task 9 can hand the same files to HarfBuzz).
import type { FontId } from '../../core/model'

export const INK_BLUE = '#2b3a67'
export const STAMP_RED = '#b5452f'
export const PT_TO_MM = 25.4 / 72

/** CSS font stacks; Kalam is the fallback for Devanagari, which Caveat and Special Elite lack. */
export const FONT_STACK: Record<FontId, string> = {
  caveat: "'Caveat', 'Kalam', cursive",
  kalam: "'Kalam', cursive",
  'special-elite': "'Special Elite', 'Kalam', monospace",
}

export const FONT_LABEL: Record<FontId, string> = { caveat: 'Caveat', kalam: 'Kalam', 'special-elite': 'Special Elite' }

let injected = false

/** Adds the @font-face rules once. URLs follow Vite's base so the build works under a sub-path. */
export function installFonts(): void {
  if (injected || typeof document === 'undefined') return
  injected = true
  const b = import.meta.env.BASE_URL ?? './'
  const face = (family: string, file: string, weight: string) =>
    `@font-face{font-family:'${family}';src:url('${b}fonts/${file}') format('truetype');font-weight:${weight};font-display:swap}`
  const style = document.createElement('style')
  style.dataset.travelBookFonts = ''
  style.textContent = [
    face('Caveat', 'Caveat-VariableFont_wght.ttf', '400 700'),
    face('Kalam', 'Kalam-Regular.ttf', '400'),
    face('Kalam', 'Kalam-Bold.ttf', '700'),
    face('Special Elite', 'SpecialElite-Regular.ttf', '400'),
  ].join('\n')
  document.head.appendChild(style)
}
