// HarfBuzz and the fonts a travel piece's text is laid out with, loaded the first time a piece is shown (or
// asked for ahead with ensurePieceFonts) and kept for the session. Both the text fitter and the font loader
// come in by dynamic import(), so a book without pieces starts up exactly as before: HarfBuzz stays in its
// own chunk until then.
import { useEffect, useSyncExternalStore } from 'react'
import type { FontId, StyleId } from '../../core/model'
import { STYLES } from '../../core/styles'
import type { FittedText, PieceFonts } from '../../core/pieceText'
import type { Part } from '../../core/pieces'
import { loadScript } from '../../platform/latePart'

type Slot = Extract<Part, { shape: 'slot' }>
type Fit = typeof import('../../core/pieceText').fitSlot
type Letters = ReturnType<typeof import('../../platform/letters').deviceLetters>

let fit: Fit | null = null
let letters: Letters | null = null
let fitLoading: Promise<void> | null = null
const fonts = new Map<FontId, ArrayBuffer>()
const fontLoading = new Map<FontId, Promise<void>>()
const ready = new Map<StyleId, PieceFonts>() // stable snapshots, one per style
const listeners = new Set<() => void>()
let session = 0 // bumped by resetPieceFonts, so loads started before it are ignored
const changed = () => { for (const l of listeners) l() }

// One import for all fonts (the export's font loader and its cache).
let deps: Promise<typeof import('../../platform/exportDeps')> | null = null
const exportDeps = () => (deps ??= loadScript(import('../../platform/exportDeps'), 'the fonts').catch((e) => { deps = null; throw e }))

/** The fonts a style's pieces use: heading, body, and Kalam as the fallback (as in the PDF). */
const fontsOf = (theme: StyleId): FontId[] => [...new Set<FontId>([STYLES[theme].headingFont, STYLES[theme].bodyFont, 'kalam'])]

/** Starts loading HarfBuzz and the style's piece fonts, if not already loaded or on their way. */
export function ensurePieceFonts(theme: StyleId): void {
  const at = session
  fitLoading ??= loadScript(Promise.all([import('../../core/pieceText'), import('../../platform/letters')]), 'the fonts')
    .then(([m, l]) => { if (at === session) { fit = m.fitSlot; letters = l.deviceLetters(); changed() } })
    .catch(() => { if (at === session) fitLoading = null })
  for (const id of fontsOf(theme)) {
    if (fonts.has(id) || fontLoading.has(id)) continue
    fontLoading.set(id, exportDeps()
      .then((m) => m.loadFont(id))
      .then((b) => { if (at === session) { fonts.set(id, b); fontLoading.delete(id); changed() } })
      .catch(() => { if (at === session) fontLoading.delete(id) })) // tried again the next time a piece is shown
  }
}

function snapshot(theme: StyleId): PieceFonts | null {
  if (!fit) return null
  const ids = fontsOf(theme)
  if (!ids.every((id) => fonts.has(id))) return null
  let s = ready.get(theme)
  if (!s) { s = Object.fromEntries(ids.map((id) => [id, fonts.get(id)!])); ready.set(theme, s) }
  return s
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** The style's piece fonts once they and HarfBuzz are loaded; null until then. Starts the loading. */
export function usePieceFonts(theme: StyleId): PieceFonts | null {
  useEffect(() => ensurePieceFonts(theme), [theme])
  return useSyncExternalStore(subscribe, () => snapshot(theme), () => snapshot(theme))
}

/** fitSlot from pieceText, once loaded (usePieceFonts is non-null only after it is). */
export function fitPieceSlot(slot: Slot, f: PieceFonts): FittedText | null {
  if (!fit) return null
  // The letters these fonts lack are the device's own, as in the PDF; without a canvas they stay boxes.
  const l = letters
  try {
    if (l?.usable()) return fit(slot, f, { width: (t) => {
      const w = l.width(t, slot.font)
      if (!Number.isFinite(w)) throw new Error('no width')
      return w
    } })
  } catch { /* the canvas failed */ }
  return fit(slot, f)
}

/** Tests: forget everything loaded, as at the start of a session. */
export function resetPieceFonts(): void {
  session++
  fit = null
  letters = null
  fitLoading = null
  fonts.clear()
  fontLoading.clear()
  ready.clear()
}
