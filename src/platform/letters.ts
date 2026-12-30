// The device's own fonts, through a canvas: what the editor shows for letters the app's fonts lack, measured and drawn
// with the same font list. Nothing is loaded from anywhere but the app's own files.
import type { FontId } from '../core/model'
import { graphemes } from '../core/graphemes'
import { lookKey, type DeviceLetters, type LetterLook, type LetterPicture } from '../core/pdf/letters'
import { FONT_STACK, installFonts } from '../ui/render/fonts'

/** Widths are taken at a size large enough for rounding not to show. */
const MEASURE_PX = 200
/** The size a letter is looked at in, to see whether it is a box. */
const LOOK_PX = 48
/** Letters no font has, in the first and the later planes: what they look like is what a missing letter looks like. */
const NO_LETTER = ['\u0378', '\u{1fffd}']
/** Marks, joiners, spaces and controls: never a box of their own. */
const UNSEEN = /^[\p{M}\p{Default_Ignorable_Code_Point}\s\p{Cc}]$/u
/** Emoji shown as pictures. Others, such as an umbrella or a heart, are signs in the text's colour unless a picture is asked for, and the screen outlines those. */
const PICTURE = /[\p{Emoji_Presentation}\p{RI}\ufe0f\u20e3]/u

type Ctx = CanvasRenderingContext2D
const fontCss = (font: FontId, px: number, look?: LetterLook) => `${look?.italic ? 'italic ' : ''}${look?.weight ?? 400} ${px}px ${FONT_STACK[font]}`

function setUp(ctx: Ctx, font: FontId, px: number, look?: LetterLook) {
  ctx.font = fontCss(font, px, look)
  // As the page's text is: from left to right, whatever its letters.
  ctx.direction = 'ltr'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}

export function deviceLetters(): DeviceLetters & { usable(): boolean; dispose(): void } {
  let ctx: Ctx | null | undefined
  /** The canvas, once it is seen to give back what is drawn on it: some browsers' privacy settings don't let it. */
  const context = (): Ctx | null => {
    if (ctx !== undefined) return ctx
    ctx = null
    try {
      const c = document.createElement('canvas')
      c.width = 2; c.height = 1
      const x = c.getContext('2d', { willReadFrequently: true })
      if (x) {
        x.fillStyle = '#4080c0'
        x.fillRect(0, 0, 1, 1)
        const d = x.getImageData(0, 0, 2, 1).data
        if ([0x40, 0x80, 0xc0, 255, 0, 0, 0, 0].every((v, i) => Math.abs(d[i] - v) <= 4)) ctx = x
      }
    } catch { /* no canvas */ }
    return ctx
  }

  /** Widths of single characters, which a line is measured by again and again. */
  const widths = new Map<string, number>()
  const measure = (text: string, font: FontId, look?: LetterLook) => {
    const key = font + lookKey(look) + text
    let w = widths.get(key)
    if (w === undefined) {
      const x = context()!
      setUp(x, font, MEASURE_PX, look)
      w = x.measureText(text).width / MEASURE_PX
      if (text.length <= 16 && Number.isFinite(w)) widths.set(key, w)
    }
    return w
  }

  /** `text` drawn on a canvas just big enough for its letters. */
  function draw(text: string, font: FontId, px: number, color: string, look?: LetterLook): LetterPicture | null {
    const x = context()
    if (!x) return null
    setUp(x, font, px, look)
    const m = x.measureText(text)
    const left = Math.ceil(m.actualBoundingBoxLeft), right = Math.ceil(m.actualBoundingBoxRight)
    const up = Math.ceil(m.actualBoundingBoxAscent), down = Math.ceil(m.actualBoundingBoxDescent)
    if (left + right <= 0 || up + down <= 0) return { rgba: new Uint8ClampedArray(0), w: 0, h: 0, left: 0, baseline: 0 }
    // An outline is half outside the letters. Emoji are pictures and have none.
    const line = look?.outline && !graphemes(text).every((g) => PICTURE.test(g) || !g.trim()) ? look.outline * px : 0
    const edge = 2 + Math.ceil(line / 2), w = left + right + 2 * edge, h = up + down + 2 * edge
    // A new size clears the canvas and all that was set on it.
    x.canvas.width = w; x.canvas.height = h
    setUp(x, font, px, look)
    if (line) {
      x.strokeStyle = color
      x.lineWidth = line
      x.lineJoin = 'round'
      // Before the letters, so that an emoji among them is drawn over it.
      x.strokeText(text, left + edge, up + edge)
    }
    x.fillStyle = color
    x.fillText(text, left + edge, up + edge)
    return { rgba: x.getImageData(0, 0, w, h).data, w, h, left: -left - edge, baseline: up + edge }
  }

  const boxes = new Map<string, LetterPicture[]>()
  const seen = new Map<string, boolean>()
  /** Whether a character is drawn as the box of a missing one: the same picture, or in Firefox, which writes the letter's number in the box, the same frame. */
  function isBox(ch: string, font: FontId, look?: LetterLook): boolean {
    const kind = font + lookKey(look), key = kind + ch
    let r = seen.get(key)
    if (r === undefined) {
      let known = boxes.get(kind)
      if (!known) boxes.set(kind, known = NO_LETTER.map((c) => draw(c, font, LOOK_PX, '#000000', look)!))
      const p = draw(ch, font, LOOK_PX, '#000000', look)!
      r = known.some((b) => sameFrame(p, b))
      seen.set(key, r)
    }
    return r
  }

  return {
    async ready(text, font, look) {
      if (!context()) return false
      installFonts()
      // The app's own fonts too: they draw the Latin words of a line that is drawn whole.
      await document.fonts?.load(fontCss(font, LOOK_PX, look), text + 'a').catch(() => {})
      return true
    },
    usable: () => context() !== null,
    width: measure,
    draw,
    // An outline or a slant takes no letter away; another weight may be another font.
    lacks: (text, font, look) => [...new Set(text)].some((ch) => !UNSEEN.test(ch) && isBox(ch, font, look?.weight && { weight: look.weight })),
    dispose() { if (ctx) { ctx.canvas.width = 0; ctx.canvas.height = 0 } ctx = undefined },
  }
}

/** Whether two pictures have the same size, place and outer rim, 4 px deep: enough to tell a box from a letter. */
function sameFrame(a: LetterPicture, b: LetterPicture): boolean {
  if (a.w !== b.w || a.h !== b.h || a.left !== b.left || a.baseline !== b.baseline) return false
  const rim = 4
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    if (x >= rim && x < a.w - rim && y >= rim && y < a.h - rim) continue
    const i = 4 * (y * a.w + x) + 3
    if (Math.abs(a.rgba[i] - b.rgba[i]) > 8) return false
  }
  return true
}
