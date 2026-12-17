// @vitest-environment happy-dom
// "Brighten for print" on screen: filterCss picks a brightened twin of each filter, FilterDefs defines them,
// and photos, the crop tool and the Photo look thumbnails use it.
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Element } from '../../src/core/model'
import { FILTER_IDS } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { AssetContext } from '../../src/ui/assets'
import { CropTool } from '../../src/ui/Editor/CropTool'
import { PhotoLook } from '../../src/ui/Editor/PhotoLook'
import { FilterDefs, filterCss } from '../../src/ui/render/FilterDefs'
import { PhotoEl } from '../../src/ui/render/PhotoEl'

afterEach(() => cleanup())

type Photo = Extract<Element, { type: 'photo' }>
const photo = (extra: Partial<Photo> = {}): Photo =>
  ({ id: 'p', type: 'photo', box: { x: 0, y: 0, w: 90, h: 108 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', caption: '', ...extra })
const assets: AssetSource = { photoUrl: async (id) => `data:image/png;base64,${id}`, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
const idOf = (css?: string) => /^url\(#(.+)\)$/.exec(css ?? '')![1]

describe('filterCss with brighten', () => {
  it('keeps today\'s values and adds brightened twins', () => {
    expect(filterCss()).toBeUndefined()
    expect(filterCss(undefined, false)).toBeUndefined()
    expect(filterCss('sepia')).toBe('url(#tb-filter-sepia)')
    const a = filterCss(undefined, true), b = filterCss('sepia', true)
    expect(a).toMatch(/^url\(#.+\)$/)
    expect(b).not.toBe(a)
    expect(b).not.toBe(filterCss('sepia'))
  })

  it('defines each twin as a gamma transfer, then the filter matrix', () => {
    const { container } = render(<FilterDefs />)
    const get = (css?: string) => container.querySelector(`filter[id="${idOf(css)}"]`)!
    const only = get(filterCss(undefined, true))
    expect(only.getAttribute('color-interpolation-filters')).toBe('sRGB')
    expect(only.children[0].tagName.toLowerCase()).toBe('fecomponenttransfer')
    const funcs = Array.from(only.children[0].children)
    expect(funcs.map((f) => f.tagName.toLowerCase())).toEqual(['fefuncr', 'fefuncg', 'fefuncb'])
    for (const f of funcs) { expect(f.getAttribute('type')).toBe('gamma'); expect(f.getAttribute('exponent')).toBe('0.8') }
    expect(only.children.length).toBe(1)
    for (const id of FILTER_IDS) {
      const f = get(filterCss(id, true))
      expect(f.getAttribute('color-interpolation-filters')).toBe('sRGB')
      expect(f.children[0].tagName.toLowerCase()).toBe('fecomponenttransfer')
      expect(f.children[1].tagName.toLowerCase()).toBe('fecolormatrix')
    }
  })
})

describe('brighten shown on screen', () => {
  it('a brightened photo draws its image with the brighten filter', async () => {
    const { findByTestId } = render(<AssetContext.Provider value={assets}><PhotoEl el={photo({ brighten: true, filter: 'sepia' })} scale={2} theme="scrapbook" /></AssetContext.Provider>)
    const img = await findByTestId('photo-img')
    expect(img.style.filter).toBe(filterCss('sepia', true))
  })

  it('the crop tool shows it', async () => {
    const { findByTestId } = render(<AssetContext.Provider value={assets}><CropTool photoId="a.jpg" crop={{ x: 0, y: 0, w: 1, h: 1 }} win={{ w: 90, h: 108 }} brighten onCommit={() => {}} /></AssetContext.Provider>)
    const img = await findByTestId('crop-image')
    await waitFor(() => expect(img.style.filter).toBe(filterCss(undefined, true)))
  })

  it('the Photo look thumbnails show it, and the checkbox calls the handler', async () => {
    const onBrighten = vi.fn()
    const el = photo({ brighten: true })
    const { container, getByLabelText, getByText } = render(
      <AssetContext.Provider value={assets}>
        <PhotoLook el={el} onFrame={() => {}} onFilter={() => {}} onAllFrames={() => {}} onAllFilters={() => {}} onBrighten={onBrighten} />
      </AssetContext.Provider>)
    await waitFor(() => expect(container.querySelectorAll('img.tb-look__thumb').length).toBe(7))
    const imgs = Array.from(container.querySelectorAll<HTMLImageElement>('img.tb-look__thumb'))
    expect(imgs[0].style.filter).toBe(filterCss(undefined, true))
    expect(imgs[2].style.filter).toBe(filterCss('sepia', true))
    expect(getByText("Lifts shadows so the photo doesn't print murky")).toBeTruthy()
    const box = getByLabelText('Brighten for print') as HTMLInputElement
    expect(box.checked).toBe(true)
    box.click()
    expect(onBrighten).toHaveBeenLastCalledWith(false)
  })
})
