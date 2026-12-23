// Diary theme fonts (public/fonts/, TTF so Task 9 can hand the same files to HarfBuzz).
import type { FontId } from '../../core/model'
import { publicUrl } from '../../platform/publicUrl'

/** CSS font stacks; Kalam is the fallback for Devanagari, which Caveat and Special Elite lack. */
export const FONT_STACK: Record<FontId, string> = {
  caveat: "'Caveat', 'Kalam', cursive",
  kalam: "'Kalam', cursive",
  'special-elite': "'Special Elite', 'Kalam', monospace",
  'patrick-hand': "'Patrick Hand', 'Kalam', cursive",
  shadows: "'Shadows Into Light', 'Kalam', cursive",
  amatic: "'Amatic SC', 'Kalam', cursive",
  playfair: "'Playfair Display', 'Kalam', serif",
  nunito: "'Nunito', 'Kalam', sans-serif",
}

export const FONT_LABEL: Record<FontId, string> = {
  caveat: 'Caveat',
  kalam: 'Kalam',
  'special-elite': 'Special Elite',
  'patrick-hand': 'Patrick Hand',
  shadows: 'Shadows Into Light',
  amatic: 'Amatic SC',
  playfair: 'Playfair Display',
  nunito: 'Nunito',
}

let injected = false

/** Adds the @font-face rules once. publicUrl follows Vite's base so the build works under a sub-path. */
export function installFonts(): void {
  if (injected || typeof document === 'undefined') return
  injected = true
  const face = (family: string, file: string, weight: string) =>
    `@font-face{font-family:'${family}';src:url('${publicUrl(`fonts/${file}`)}') format('truetype');font-weight:${weight};font-display:swap}`
  const style = document.createElement('style')
  style.dataset.travelBookFonts = ''
  style.textContent = [
    face('Caveat', 'Caveat-VariableFont_wght.ttf', '400 700'),
    face('Kalam', 'Kalam-Regular.ttf', '400'),
    face('Kalam', 'Kalam-Bold.ttf', '700'),
    face('Special Elite', 'SpecialElite-Regular.ttf', '400'),
    face('Patrick Hand', 'PatrickHand-Regular.ttf', '400'),
    face('Shadows Into Light', 'ShadowsIntoLight-Regular.ttf', '400'),
    face('Amatic SC', 'AmaticSC-Bold.ttf', '700'),
    face('Playfair Display', 'PlayfairDisplay-VariableFont_wght.ttf', '400 700'),
    face('Nunito', 'Nunito-VariableFont_wght.ttf', '400 700'),
  ].join('\n')
  document.head.appendChild(style)
}
