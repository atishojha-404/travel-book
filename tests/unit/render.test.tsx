// @vitest-environment happy-dom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Book, Element, Page } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { AssetContext, type AssetSource } from '../../src/ui/assets'
import { spreadCount, spreadPages } from '../../src/ui/Editor/SpreadView'
import { coverFit, PT_TO_MM } from '../../src/core/style'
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
