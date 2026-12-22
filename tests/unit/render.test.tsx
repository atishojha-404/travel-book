// @vitest-environment happy-dom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Book, Element, Page } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { AssetContext, type AssetSource } from '../../src/ui/assets'
import { spreadCount, spreadPages } from '../../src/ui/Editor/SpreadView'
import { BORDER_MM, coverFit, filmHoles, FILM, INK_BLUE, POLAROID_CAPTION_MM, PT_TO_MM, roundedRadius } from '../../src/core/style'
import { patternShapes } from '../../src/core/pattern'
import { FILTER_IDS, PATTERN_IDS, type FrameId, type FilterId, type StyleId } from '../../src/core/model'
import { FILTERS, matrixValues } from '../../src/core/filters'
import { FONT_SCALE } from '../../src/core/styles'
import { FilterDefs, filterCss } from '../../src/ui/render/FilterDefs'
import { CropTool } from '../../src/ui/Editor/CropTool'
import { missingFontPx } from '../../src/ui/render/PhotoEl'
import { PageView, background as background_ } from '../../src/ui/render/PageView'
import { paperSpec } from '../../src/core/paper'
import { FONT_LABEL, FONT_STACK } from '../../src/ui/render/fonts'

afterEach(cleanup)

const assets = (urls: Record<string, string>): AssetSource => ({
  photoUrl: async (id) => urls[id] ?? null,
  userStickerUrl: async () => null,
  saveUserSticker: async () => { throw new Error('no') },
})

function bookWith(elements: Element[], background: 'lined' | 'kraft' = 'lined'): Book {
  return { ...newBook('T', 'A'), pages: [{ id: 'p1', kind: 'content', background, elements }, { id: 'p2', kind: 'content', background, elements: [] }] }
}

describe('PageView', () => {
  it('places elements in mm × scale and draws trim, bleed and safe guides', () => {
    const a = bookWith([{ id: 't', type: 'tape', box: { x: 10, y: 20, w: 30, h: 8 }, rotation: 5, color: '#f4d03f' }])
    const b = { ...a, pages: [a.pages[1], a.pages[0]] } // the tape's page is now index 1
    const { container } = render(<PageView page={b.pages[1]} book={b} scale={2} showGuides />)
    const page = container.querySelector('[data-testid="page"]') as HTMLElement
    expect(page.dataset.side).toBe('left') // index 1
    expect(page.style.width).toBe(`${203.2 * 2}px`)
    const el = container.querySelector('[data-testid="el"]') as HTMLElement
    expect([el.style.left, el.style.top, el.style.width, el.style.height]).toEqual(['20px', '40px', '60px', '16px'])
    expect(el.style.transform).toBe('rotate(5deg)')
    expect(container.querySelector('[data-guide="bleed"]')).toBeTruthy()
    expect(container.querySelector('[data-guide="trim"]')).toBeTruthy()
    const safe = container.querySelector('[data-guide="safe"]') as HTMLElement
    expect(safe.style.left).toBe(`${5 * 2}px`) // left page: outer margin on the left, gutter on the right
    expect(safe.style.width).toBe(`${(203.2 - 20) * 2}px`)
  })

  it('lined paper is cream with an 8 mm line pitch; kraft is brown', () => {
    const lined = render(<PageView page={bookWith([]).pages[0]} book={bookWith([])} scale={3} />)
    const p = lined.container.querySelector('[data-testid="page"]') as HTMLElement
    expect(p.style.backgroundColor).toMatch(/#f3ead8|rgb\(243, 234, 216\)/)
    expect(p.style.backgroundImage).toContain('24px')
    cleanup()
    const b = bookWith([], 'kraft')
    const kraft = render(<PageView page={b.pages[0]} book={b} scale={3} />)
    expect((kraft.container.querySelector('[data-testid="page"]') as HTMLElement).style.background).toMatch(/#6b4a2b|rgb\(107, 74, 43\)/)
  })

  it('an old lined page\'s CSS is unchanged', () => {
    const b = bookWith([])
    const { container } = render(<PageView page={b.pages[0]} book={b} scale={3} />)
    const p = container.querySelector('[data-testid="page"]') as HTMLElement
    expect(p.style.backgroundColor).toMatch(/#f3ead8|rgb\(243, 234, 216\)/)
    expect(p.style.backgroundImage).toBe('repeating-linear-gradient(to bottom, transparent 0, transparent 23px, rgba(70, 100, 150, 0.16) 23px, rgba(70, 100, 150, 0.16) 24px)')
  })

  it('dotted and grid pages draw a pattern at 8 mm pitch', () => {
    for (const background of ['dotted', 'grid'] as const) {
      const b = bookWith([])
      const page = { ...b.pages[0], background }
      const { container } = render(<PageView page={page} book={b} scale={3} />)
      const p = container.querySelector('[data-testid="page"]') as HTMLElement
      expect(p.style.backgroundImage).toContain('24px')
      expect(p.style.backgroundImage).toContain(background === 'dotted' ? 'radial-gradient' : 'repeating-linear-gradient(to right')
      cleanup()
    }
  })

  it('dots and grid lines use the opaque pre-blended ink of the PDF; dots are at least 1 px across at editor zoom', () => {
    const b = bookWith([])
    const hexRgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`
    for (const background of ['dotted', 'grid'] as const) {
      const page = { ...b.pages[0], background }
      const ink = paperSpec(page, b).ink
      const css = background_(page, b, 2.2)
      expect(css.backgroundImage).not.toContain('rgba(')
      expect(String(css.backgroundImage).includes(ink) || String(css.backgroundImage).includes(hexRgb(ink))).toBe(true)
    }
    // 0.9 mm at 2.2 px/mm is a 0.99 px radius: held at 1 px. At 3 px/mm it is 1.35 px.
    expect(background_({ ...b.pages[0], background: 'dotted' }, b, 2.2).backgroundImage).toContain(' 1px, transparent 1px')
    expect(background_({ ...b.pages[0], background: 'dotted' }, b, 3).backgroundImage).toContain(' 1.35px, transparent 1.35px')
  })

  it('a texture page cover-fits the texture to the bleed box (as in the PDF), offset by the bleed inside a page-sized clip', () => {
    const b = bookWith([])
    const page = { ...b.pages[0], background: 'map' as const }
    const { container } = render(<PageView page={page} book={b} scale={2} />)
    const p = container.querySelector('[data-testid="page"]') as HTMLElement
    expect(p.style.backgroundImage).toBe('')
    expect(p.style.backgroundColor).toMatch(/#f3ead8|rgb\(243, 234, 216\)/)
    const tex = container.querySelector('[data-testid="paper-texture"]') as HTMLElement
    const { bleed, trim } = b
    expect(tex.style.backgroundImage).toMatch(/papers\/map\.jpg/)
    expect(tex.style.backgroundSize).toBe('cover')
    expect(tex.style.left).toBe(`${-bleed * 2}px`)
    expect(tex.style.top).toBe(`${-bleed * 2}px`)
    expect(tex.style.width).toBe(`${(trim.w + 2 * bleed) * 2}px`)
    expect(tex.style.height).toBe(`${(trim.h + 2 * bleed) * 2}px`)
    expect(tex.style.pointerEvents).toBe('none')
    const clip = tex.parentElement as HTMLElement
    expect(clip.dataset.testid).toBe('paper-texture-clip')
    expect(clip.style.overflow).toBe('hidden')
    // Swatches and previews still get the texture straight from background().
    expect(background_(page, b, 1.5).backgroundImage).toMatch(/papers\/map\.jpg/)
  })

  it('a cover pattern is an SVG of the bleed box with the shapes and ink of the PDF, on the page and in swatches', () => {
    const b = bookWith([])
    const { bleed, trim } = b
    for (const pattern of PATTERN_IDS) {
      const page: Page = { ...b.pages[0], kind: 'cover', background: 'plain', paperColor: '#e3d3b4', pattern }
      const css = background_(page, b, 2)
      expect(css.backgroundColor).toBe('#e3d3b4')
      expect(css.backgroundSize).toBe(`${(trim.w + 2 * bleed) * 2}px ${(trim.h + 2 * bleed) * 2}px`)
      expect(css.backgroundPosition).toBe(`${-bleed * 2}px ${-bleed * 2}px`)
      const url = /^url\("data:image\/svg\+xml,([^"#<> ]+)"\)$/.exec(String(css.backgroundImage))!
      const svg = decodeURIComponent(url[1])
      expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')).toBeNull()
      expect(svg).toContain(`fill="${paperSpec(page, b).ink}"`)
      // Every shape, in its own numbers; the lines of one width share a path, in order.
      const shapes = patternShapes(pattern, trim, bleed)
      const drawn = pattern === 'stripes' ? [...svg.matchAll(/<rect x="(.+?)" y="(.+?)" width="(.+?)" height="(.+?)"/g)].map((m) => m.slice(1).map(Number))
        : pattern === 'dots' ? [...svg.matchAll(/<circle cx="(.+?)" cy="(.+?)" r="(.+?)"/g)].map((m) => m.slice(1).map(Number))
        : [...svg.matchAll(/<path d="M(.+?)" fill="none" stroke="(.+?)" stroke-width="(.+?)"/g)].flatMap((m) => {
          expect(m[2]).toBe(paperSpec(page, b).ink)
          return m[1].split('M').map((d) => [+m[3], ...d.split(',').map(Number)])
        })
      const wanted = shapes.map((s) => (s.kind === 'rect' ? [s.box.x, s.box.y, s.box.w, s.box.h] : s.kind === 'dot' ? [s.x, s.y, s.r] : [s.width, ...s.pts]))
      const sorted = (v: number[][]) => v.map((x) => x.join(' ')).sort()
      expect(sorted(drawn)).toEqual(sorted(wanted))

      const { container } = render(<PageView page={page} book={b} scale={2} />)
      const p = container.querySelector('[data-testid="page"]') as HTMLElement
      expect(p.style.backgroundImage).toContain('data:image/svg+xml')
      cleanup()
    }
  })

  it('a thumbnail thickens the lines of a pattern to half a pixel', () => {
    const b = bookWith([])
    const css = background_({ ...b.pages[0], background: 'plain', pattern: 'contours' }, b, 0.25)
    expect(decodeURIComponent(String(css.backgroundImage))).toContain('stroke-width="2"')
  })

  it('the dark band of a photo cover lies behind the title, and over the foot of a back with its own photo', async () => {
    const photo = { background: 'photo' as const, bgPhotoId: 'x', elements: [] }
    const base: Book = { ...bookWith([]), photos: [{ id: 'x', relPath: 'x.jpg', size: 1, takenAt: null }], pages: [{ id: 'c', kind: 'cover', ...photo }, { id: 'b', kind: 'back', ...photo }] }
    const band = async (book: Book, i: number) => {
      const { findByTestId } = render(<AssetContext.Provider value={assets({ x: 'blob:x' })}><PageView page={book.pages[i]} book={book} scale={2} /></AssetContext.Provider>)
      const { top, height } = (await findByTestId('paper-band')).style
      cleanup()
      return [parseFloat(top), parseFloat(height)]
    }
    for (const [titleAt, top] of [[undefined, 0], ['top', 0], ['middle', 34], ['bottom', 68]] as const) {
      const [t, h] = await band({ ...base, cover: { design: 'photo', ...(titleAt ? { titleAt } : {}) } }, 0)
      expect(t).toBeCloseTo(top)
      expect(h).toBeCloseTo(32)
    }
    const [t, h] = await band({ ...base, backCover: { design: 'photo' } }, 1)
    expect(t).toBeCloseTo(55)
    expect(h).toBeCloseTo(45)
  })

  it('a tinted page and a cloth page use their base colour', () => {
    const b = bookWith([])
    const tinted = render(<PageView page={{ ...b.pages[0], paperColor: '#e6edf5' }} book={b} scale={3} />)
    expect((tinted.container.querySelector('[data-testid="page"]') as HTMLElement).style.backgroundColor).toMatch(/#e6edf5|rgb\(230, 237, 245\)/)
    cleanup()
    const cloth = render(<PageView page={{ ...b.pages[0], background: 'cloth', paperColor: '#2c3e5c' }} book={b} scale={3} />)
    const c = cloth.container.querySelector('[data-testid="page"]') as HTMLElement
    expect(c.style.backgroundColor).toMatch(/#2c3e5c|rgb\(44, 62, 92\)/)
    expect(c.style.backgroundImage).toContain('3px')
  })

  it('cloth below 2 px/mm is its base colour only (the weave would fill in as solid ink)', () => {
    const b = bookWith([])
    const page: Page = { ...b.pages[0], background: 'cloth', paperColor: '#2c3e5c' }
    for (const scale of [0.5, 1, 1.9]) {
      const { container } = render(<PageView page={page} book={b} scale={scale} />)
      const c = container.querySelector('[data-testid="page"]') as HTMLElement
      expect(c.style.backgroundColor).toMatch(/#2c3e5c|rgb\(44, 62, 92\)/)
      expect(c.style.backgroundImage).toBe('')
      cleanup()
    }
    const { container } = render(<PageView page={page} book={b} scale={2} />)
    expect((container.querySelector('[data-testid="page"]') as HTMLElement).style.backgroundImage).toContain('repeating-linear-gradient')
  })

  it('shows a polaroid with its caption, and "Photo missing" when there is no thumbnail', async () => {
    const b = bookWith([
      { id: 'a', type: 'photo', box: { x: 10, y: 10, w: 60, h: 72 }, rotation: 3, photoId: 'have.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: 'Summit!' },
      { id: 'b', type: 'photo', box: { x: 80, y: 10, w: 60, h: 72 }, rotation: 0, photoId: 'gone.dng', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid' },
      { id: 'c', type: 'photo', box: { x: 10, y: 100, w: 30, h: 30 }, rotation: 0, photoId: 'have.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', role: 'crew-face' },
    ])
    const { container, getByText } = render(
      <AssetContext.Provider value={assets({ 'have.jpg': 'data:image/jpeg;base64,AAAA' })}><PageView page={b.pages[0]} book={b} scale={2} /></AssetContext.Provider>,
    )
    expect(getByText('Summit!')).toBeTruthy()
    await waitFor(() => expect(container.querySelectorAll('[data-testid="photo-missing"]')).toHaveLength(1))
    expect(container.querySelector('[data-id="b"] [data-testid="photo-missing"]')).toBeTruthy()
    // Lettered as in the PDF: Kalam, 7–14 pt by the window width.
    const missing = container.querySelector('[data-testid="photo-missing"]') as HTMLElement
    expect(missing.style.fontFamily).toContain('Kalam')
    expect(container.querySelectorAll('[data-testid="photo-img"]')).toHaveLength(2)
    const face = container.querySelector('[data-id="c"] [data-testid="photo-img"]')!.parentElement as HTMLElement
    expect(face.style.borderRadius).toBe('50%')
    expect(face.style.border).toContain('2px solid') // 1 mm at 2 px/mm, as in the PDF
  })
})

describe('coverFit', () => {
  it('fills the window with the crop region, centred', () => {
    // 400x300 image, centre-square crop, into a 100x100 window.
    const f = coverFit({ x: 0.125, y: 0, w: 0.75, h: 1 }, { w: 400, h: 300 }, { w: 100, h: 100 })
    expect(f.height).toBeCloseTo(100)
    expect(f.width).toBeCloseTo(133.33, 1)
    expect(f.left).toBeCloseTo(-16.67, 1)
    expect(f.top).toBeCloseTo(0)
  })
})

describe('spreads', () => {
  it('puts page 1 alone on the right, then pairs', () => {
    expect(spreadCount(8)).toBe(5)
    expect(spreadPages(8, 0)).toEqual([null, 0])
    expect(spreadPages(8, 1)).toEqual([1, 2])
    expect(spreadPages(8, 4)).toEqual([7, null])
  })
})

describe('missingFontPx', () => {
  it('matches the PDF: 7 pt minimum, 14 pt maximum, else a tenth of the width', () => {
    const scale = 2
    expect(missingFontPx(10, scale)).toBeCloseTo(7 * PT_TO_MM * scale)
    expect(missingFontPx(2000, scale)).toBeCloseTo(14 * PT_TO_MM * scale)
    const wMm = 35, wPt = (wMm * 72) / 25.4
    expect(missingFontPx(wMm * scale, scale)).toBeCloseTo((wPt / 10) * PT_TO_MM * scale)
  })
})

describe('font stacks', () => {
  it('every FontId has a CSS stack ending in the Kalam fallback', () => {
    expect(Object.keys(FONT_STACK)).toHaveLength(8)
    expect(Object.keys(FONT_LABEL)).toHaveLength(8)
    for (const stack of Object.values(FONT_STACK)) expect(stack).toContain("'Kalam'")
  })
})

describe('photo paper', () => {
  const photoBook = (kind: 'content' | 'cover', extra: Partial<Page> = {}, photoId = 'ph'): Book => {
    const b = newBook('T', 'A')
    b.photos = [{ id: 'ph', relPath: 'a.jpg', size: 1, takenAt: null }]
    b.pages = [{ id: 'p1', kind, background: 'photo', bgPhotoId: photoId, elements: [{ id: 't', type: 'tape', box: { x: 1, y: 1, w: 10, h: 5 }, rotation: 0, color: '#f4d03f' }], ...extra }]
    return b
  }
  const view = (b: Book, urls: Record<string, string> = { ph: 'data:image/png;base64,AAAA' }) =>
    render(<AssetContext.Provider value={assets(urls)}><PageView page={b.pages[0]} book={b} scale={2} /></AssetContext.Provider>)

  it('a photo page shows the photo cover-fitted under a white wash of opacity bgFade', async () => {
    const { container } = view(photoBook('content', { bgFade: 0.5 }))
    const img = await waitFor(() => { const i = container.querySelector('img[data-testid="paper-photo"]') as HTMLImageElement; expect(i).toBeTruthy(); return i })
    expect(img.style.objectFit).toBe('cover')
    expect(img.style.pointerEvents).toBe('none')
    const fade = container.querySelector('[data-testid="paper-fade"]') as HTMLElement
    expect(fade.style.opacity).toBe('0.5')
    expect(fade.style.background).toBe('#ffffff')
    expect(fade.style.pointerEvents).toBe('none')
    expect(container.querySelector('[data-testid="paper-band"]')).toBeNull()
    expect(container.querySelectorAll('[data-testid="el"]').length).toBe(1)
  })

  it('a photo cover draws the dark band over the top 32%', async () => {
    const { container } = view(photoBook('cover'))
    await waitFor(() => expect(container.querySelector('img[data-testid="paper-photo"]')).toBeTruthy())
    const band = container.querySelector('[data-testid="paper-band"]') as HTMLElement
    expect(band.style.height).toBe('32%')
    expect(band.style.top).toBe('0px')
    expect(band.style.opacity).toBe('0.35')
    expect(band.style.pointerEvents).toBe('none')
    expect(container.querySelector('[data-testid="paper-fade"]')).toBeNull() // a cover's default fade is 0
  })

  it('the photo is cover-fitted to the bleed box (as in the PDF), offset by the bleed inside a page-sized clip', async () => {
    const b = photoBook('content')
    const { container } = view(b)
    const img = await waitFor(() => { const i = container.querySelector('img[data-testid="paper-photo"]') as HTMLImageElement; expect(i).toBeTruthy(); return i })
    const { bleed, trim } = b
    expect(img.style.left).toBe(`${-bleed * 2}px`)
    expect(img.style.top).toBe(`${-bleed * 2}px`)
    expect(img.style.width).toBe(`${(trim.w + 2 * bleed) * 2}px`)
    expect(img.style.height).toBe(`${(trim.h + 2 * bleed) * 2}px`)
    const clip = img.parentElement as HTMLElement
    expect(clip.dataset.testid).toBe('paper-photo-clip')
    expect(clip.style.overflow).toBe('hidden')
    expect(parseFloat(clip.style.inset)).toBe(0)
  })

  it('a photo cover whose photo is missing is charcoal, so the cream title stays readable', async () => {
    const { container } = view(photoBook('cover', {}, 'nope'), {})
    await new Promise((r) => setTimeout(r, 20))
    expect(container.querySelector('img')).toBeNull()
    expect((container.querySelector('[data-testid="page"]') as HTMLElement).style.backgroundColor).toMatch(/#3a3a3c|rgb\(58, 58, 60\)/)
  })

  it('a photo page whose photo is missing shows plain paper in its tint, not "Photo missing"', async () => {
    for (const b of [photoBook('content', { paperColor: '#e8d9b5' }), photoBook('content', { paperColor: '#e8d9b5' }, 'nope')]) {
      const { container } = view(b, {})
      await new Promise((r) => setTimeout(r, 20))
      expect(container.querySelector('img')).toBeNull()
      expect(container.textContent).not.toContain('Photo missing')
      expect((container.querySelector('[data-testid="page"]') as HTMLElement).style.backgroundColor).toBe('#e8d9b5')
      cleanup()
    }
  })
})

describe('illustration', () => {
  it('an illustrated cover shows the illustration image in the lower two thirds', () => {
    const b = newBook('T', 'A')
    b.pages = [{ id: 'c', kind: 'cover', background: 'plain', paperColor: '#f3ead8', illustration: 'mountains', elements: [{ id: 't', type: 'tape', box: { x: 1, y: 1, w: 10, h: 5 }, rotation: 0, color: '#f4d03f' }] }]
    const { container } = render(<PageView page={b.pages[0]} book={b} scale={2} />)
    const img = container.querySelector('img[data-testid="paper-illustration"]') as HTMLImageElement
    expect(img).toBeTruthy()
    expect(img.getAttribute('src')).toMatch(/illustrations\/mountains\.svg$/)
    expect(img.alt).toBe('')
    // The box is bleed-box wide and 2/3 of the trim tall, on the bleed box's bottom edge (trim origin, scale 2);
    // contain + bottom keeps the aspect. The bleed part is clipped by the page-sized wrapper.
    const { bleed, trim } = b
    expect(img.style.left).toBe(`${-bleed * 2}px`)
    expect(img.style.bottom).toBe(`${-bleed * 2}px`)
    expect(img.style.width).toBe(`${(trim.w + 2 * bleed) * 2}px`)
    expect(parseFloat(img.style.height)).toBeCloseTo((2 / 3) * trim.h * 2, 4)
    const clip = img.parentElement as HTMLElement
    expect(clip.dataset.testid).toBe('paper-illustration-clip')
    expect(clip.style.overflow).toBe('hidden')
    expect(parseFloat(clip.style.inset)).toBe(0)
    expect(img.style.objectFit).toBe('contain')
    expect(img.style.objectPosition).toBe('center bottom')
    expect(img.style.pointerEvents).toBe('none')
    expect((container.querySelector('[data-testid="page"]') as HTMLElement).style.backgroundColor).toBe('#f3ead8')
    // Below the elements.
    const page = container.querySelector('[data-testid="page"]')!
    const kids = Array.from(page.children)
    expect(kids.indexOf(clip)).toBeLessThan(kids.indexOf(container.querySelector('[data-testid="el"]')!))
  })

  it('a page without an illustration has no illustration image', () => {
    const b = newBook('T', 'A')
    b.pages = [{ id: 'c', kind: 'cover', background: 'plain', paperColor: '#f3ead8', elements: [] }]
    const { container } = render(<PageView page={b.pages[0]} book={b} scale={2} />)
    expect(container.querySelector('img')).toBeNull()
  })
})

describe('missing photo words', () => {
  it("a German book's missing photo shows the PDF's words in the editor", async () => {
    const b: Book = { ...bookWith([{ id: 'g', type: 'photo', box: { x: 10, y: 10, w: 60, h: 72 }, rotation: 0, photoId: 'gone.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid' }]), lang: 'de' }
    const { container } = render(<AssetContext.Provider value={assets({})}><PageView page={b.pages[0]} book={b} scale={2} /></AssetContext.Provider>)
    await waitFor(() => expect(container.querySelector('[data-testid="photo-missing"]')).toBeTruthy())
    expect(container.querySelector('[data-testid="photo-missing"]')!.textContent).toBe('Foto fehlt')
  })
})

describe('photo frames (diary DOM unchanged)', () => {
  const photo = (frame: 'none' | 'polaroid', photoId: string): Element =>
    ({ id: 'f', type: 'photo', box: { x: 10, y: 10, w: 60, h: 72 }, rotation: 0, photoId, crop: { x: 0, y: 0, w: 1, h: 1 }, frame, caption: 'Hi' })
  const html = async (frame: 'none' | 'polaroid', photoId: string) => {
    const b = bookWith([photo(frame, photoId)])
    const { container } = render(<AssetContext.Provider value={assets({ 'have.jpg': 'data:image/jpeg;base64,AAAA' })}><PageView page={b.pages[0]} book={b} scale={2} /></AssetContext.Provider>)
    await waitFor(() => expect(container.querySelector('[data-testid="photo-img"], [data-testid="photo-missing"]')).toBeTruthy())
    const out = (container.querySelector('[data-id="f"] > [data-testid="el-clip"]') as HTMLElement).innerHTML
    cleanup()
    return out
  }
  it('none and polaroid render exactly as before', async () => {
    expect(await html('none', 'have.jpg')).toMatchInlineSnapshot(`"<div style="position: absolute; overflow: hidden; background: #d9d4cc; inset: 0;"><img alt="" draggable="false" data-testid="photo-img" style="position: absolute; max-width: none; user-select: none; pointer-events: none; visibility: visible;" src="data:image/jpeg;base64,AAAA"></div>"`)
    expect(await html('none', 'gone.jpg')).toMatchInlineSnapshot(`"<div style="position: absolute; overflow: hidden; background: #d9d4cc; inset: 0; display: flex; align-items: center; justify-content: center; color: #6d675e; font-family: Kalam, cursive; font-size: 9.877778px; line-height: 1.15; text-align: center;" data-testid="photo-missing">Photo missing</div>"`)
    expect(await html('polaroid', 'have.jpg')).toMatchInlineSnapshot(`"<div style="position: absolute; inset: 0; background: #fffefa; box-shadow: 0 1px 2px #0003, 0 3px 8px #0002;"><div style="position: absolute; overflow: hidden; background: #d9d4cc; left: 6px; top: 6px; right: 6px; bottom: 24px;"><img alt="" draggable="false" data-testid="photo-img" style="position: absolute; max-width: none; user-select: none; pointer-events: none; visibility: visible;" src="data:image/jpeg;base64,AAAA"></div><div data-testid="caption" style="position: absolute; left: 6px; right: 6px; bottom: 0px; height: 24px; display: flex; align-items: center; justify-content: center; font-family: Caveat, Kalam, cursive; font-size: 13.2px; color: #2b3a67; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1;">Hi</div></div>"`)
    expect(await html('polaroid', 'gone.jpg')).toMatchInlineSnapshot(`"<div style="position: absolute; inset: 0; background: #fffefa; box-shadow: 0 1px 2px #0003, 0 3px 8px #0002;"><div style="position: absolute; overflow: hidden; background: #d9d4cc; left: 6px; top: 6px; right: 6px; bottom: 24px; display: flex; align-items: center; justify-content: center; color: #6d675e; font-family: Kalam, cursive; font-size: 9.877778px; line-height: 1.15; text-align: center;" data-testid="photo-missing">Photo missing</div><div data-testid="caption" style="position: absolute; left: 6px; right: 6px; bottom: 0px; height: 24px; display: flex; align-items: center; justify-content: center; font-family: Caveat, Kalam, cursive; font-size: 13.2px; color: #2b3a67; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1;">Hi</div></div>"`)
  })
})

describe('photo frames and filters', () => {
  const box = { x: 10, y: 10, w: 60, h: 72 }
  const photo = (frame: FrameId, photoId = 'have.jpg', filter?: FilterId): Element =>
    ({ id: 'f', type: 'photo', box, rotation: 0, photoId, crop: { x: 0, y: 0, w: 1, h: 1 }, frame, caption: 'Hi', ...(filter ? { filter } : {}) })
  const view = async (el: Element, theme: StyleId = 'diary') => {
    const b = { ...bookWith([el]), theme }
    const r = render(<AssetContext.Provider value={assets({ 'have.jpg': 'data:image/jpeg;base64,AAAA' })}><PageView page={b.pages[0]} book={b} scale={2} /></AssetContext.Provider>)
    await waitFor(() => expect(r.container.querySelector('[data-testid="photo-img"], [data-testid="photo-missing"]')).toBeTruthy())
    return r.container.querySelector('[data-id="f"] > [data-testid="el-clip"]') as HTMLElement // the content, inside the trim clip
  }
  const win = (root: HTMLElement) => (root.querySelector('[data-testid="photo-img"]')?.parentElement ?? root.querySelector('[data-testid="photo-missing"]')) as HTMLElement

  it('draws no picture when the frame leaves the window no room', async () => {
    const ok: Element = { ...photo('none'), id: 'ok' }
    const tiny = (frame: FrameId, w: number, h: number, photoId: string): Element =>
      ({ ...photo(frame, photoId), id: 't', box: { x: 100, y: 10, w, h } })
    for (const t of [tiny('polaroid', 5, 10, 'have.jpg'), tiny('polaroid', 5, 10, 'gone.jpg'), tiny('border', 4, 20, 'have.jpg'), tiny('film', 2, 20, 'gone.jpg')]) {
      const b = bookWith([ok, t])
      const r = render(<AssetContext.Provider value={assets({ 'have.jpg': 'data:image/jpeg;base64,AAAA' })}><PageView page={b.pages[0]} book={b} scale={2} /></AssetContext.Provider>)
      await waitFor(() => expect(r.container.querySelector('[data-id="ok"] [data-testid="photo-img"]')).toBeTruthy())
      await new Promise((res) => setTimeout(res, 20))
      const root = r.container.querySelector('[data-id="t"]') as HTMLElement
      expect(root.querySelector('[data-testid="photo-img"], [data-testid="photo-missing"]')).toBeNull()
      if (t.type === 'photo' && t.frame === 'polaroid') expect(root.querySelector('[data-testid="caption"]')?.textContent).toBe('Hi')
      r.unmount()
    }
  })

  it('FilterDefs matches FILTERS', () => {
    const { container } = render(<FilterDefs />)
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('width')).toBe('0')
    expect(svg.getAttribute('height')).toBe('0')
    expect(svg.style.position).toBe('absolute')
    for (const id of FILTER_IDS) {
      const f = container.querySelector(`filter[id="tb-filter-${id}"]`) as SVGElement
      expect(f.getAttribute('color-interpolation-filters')).toBe('sRGB')
      const m = f.querySelector('feColorMatrix') as SVGElement
      expect(m.getAttribute('type')).toBe('matrix')
      expect(m.getAttribute('values')).toBe(matrixValues(FILTERS[id]))
    }
    expect(filterCss('sepia')).toBe('url(#tb-filter-sepia)')
    expect(filterCss(undefined)).toBeUndefined()
  })

  it("a filtered photo's img has filter url", async () => {
    const root = await view(photo('none', 'have.jpg', 'sepia'))
    expect((root.querySelector('[data-testid="photo-img"]') as HTMLElement).style.filter).toBe('url(#tb-filter-sepia)')
  })

  it('border: the card has a 2.5 mm inset window', async () => {
    const root = await view(photo('border'))
    const card = root.firstElementChild as HTMLElement
    expect(card.style.background).toMatch(/#fffefa|rgb\(255, 254, 250\)/)
    expect(card.style.boxShadow).toBeTruthy()
    const w = win(root)
    expect([w.style.left, w.style.top]).toEqual([`${BORDER_MM * 2}px`, `${BORDER_MM * 2}px`])
    expect(parseFloat(w.style.width)).toBeCloseTo((box.w - 2 * BORDER_MM) * 2)
    expect(parseFloat(w.style.height)).toBeCloseTo((box.h - 2 * BORDER_MM) * 2)
    expect(root.querySelector('[data-testid="caption"]')).toBeNull()
  })

  it("rounded: the window's borderRadius is roundedRadius × scale, with the shadow on the window", async () => {
    const root = await view(photo('rounded'))
    const w = win(root)
    expect(w.style.borderRadius).toBe(`${roundedRadius(box.w, box.h) * 2}px`)
    expect(w.style.boxShadow).toBeTruthy()
    expect(parseFloat(w.style.inset)).toBe(0)
  })

  it('round: the window is clipped to 50%, with the shadow on the window', async () => {
    const w = win(await view(photo('round')))
    expect(w.style.borderRadius).toBe('50%')
    expect(w.style.boxShadow).toBeTruthy()
  })

  it('film: a #1c1c1c strip with filmHoles holes and the window between the bands', async () => {
    const root = await view(photo('film'))
    const strip = root.firstElementChild as HTMLElement
    expect(strip.style.background).toMatch(/#1c1c1c|rgb\(28, 28, 28\)/)
    expect(strip.style.boxShadow).toBeTruthy()
    const holes = root.querySelectorAll('[data-testid="film-hole"]')
    const want = filmHoles(box.w, box.h)
    expect(want.length).toBeGreaterThan(0)
    expect(holes).toHaveLength(want.length)
    const h0 = holes[0] as HTMLElement
    expect(h0.style.background).toMatch(/#efe9dd|rgb\(239, 233, 221\)/)
    expect(parseFloat(h0.style.left)).toBeCloseTo(want[0].x * 2)
    expect(parseFloat(h0.style.width)).toBeCloseTo(want[0].w * 2)
    // Rounded holes, the same radius as the PDF draws.
    expect(parseFloat(h0.style.borderRadius)).toBeCloseTo(FILM.holeRadius * want[0].w * 2)
    const w = win(root)
    expect(parseFloat(w.style.left)).toBeCloseTo(FILM.side * 2)
    expect(parseFloat(w.style.top)).toBeCloseTo(FILM.band * box.h * 2)
    expect(parseFloat(w.style.height)).toBeCloseTo((1 - 2 * FILM.band) * box.h * 2)
    expect(parseFloat(w.style.width)).toBeCloseTo((box.w - 2 * FILM.side) * 2)
  })

  it('missing photo keeps the frame and gets no filter', async () => {
    const root = await view(photo('round', 'nope.jpg', 'sepia'))
    const m = root.querySelector('[data-testid="photo-missing"]') as HTMLElement
    expect(m).toBeTruthy()
    expect(m.style.borderRadius).toBe('50%')
    expect(m.style.filter).toBe('')
    expect(root.querySelector('[style*="filter"]')).toBeNull()
    cleanup()
    const r2 = await view(photo('rounded', 'nope.jpg', 'bw'))
    expect((r2.querySelector('[data-testid="photo-missing"]') as HTMLElement).style.borderRadius).toBe(`${roundedRadius(box.w, box.h) * 2}px`)
  })

  it('caption follows the style', async () => {
    const m = (await view(photo('polaroid'), 'minimal')).querySelector('[data-testid="caption"]') as HTMLElement
    expect(m.style.fontFamily).toBe(FONT_STACK.nunito.replace(/'/g, ''))
    expect(m.style.color).toMatch(/#222222|rgb\(34, 34, 34\)/)
    expect(parseFloat(m.style.fontSize)).toBeCloseTo(POLAROID_CAPTION_MM * FONT_SCALE.nunito * 2)
    cleanup()
    const d = (await view(photo('polaroid'), 'diary')).querySelector('[data-testid="caption"]') as HTMLElement
    expect(d.style.fontFamily).toBe(FONT_STACK.caveat.replace(/'/g, ''))
    expect(d.style.color).toMatch(new RegExp(`${INK_BLUE}|rgb\\(43, 58, 103\\)`))
    expect(parseFloat(d.style.fontSize)).toBeCloseTo(POLAROID_CAPTION_MM * 2)
  })

  it('the crop tool previews the filter', async () => {
    const { findByTestId } = render(<AssetContext.Provider value={assets({ 'have.jpg': 'data:image/jpeg;base64,AAAA' })}>
      <CropTool photoId="have.jpg" crop={{ x: 0, y: 0, w: 1, h: 1 }} win={{ w: 1, h: 1 }} filter="warm" onCommit={() => {}} /></AssetContext.Provider>)
    expect((await findByTestId('crop-image')).style.filter).toBe('url(#tb-filter-warm)')
  })
})
