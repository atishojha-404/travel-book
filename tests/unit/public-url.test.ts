import { afterEach, expect, it, vi } from 'vitest'
import { publicUrl } from '../../src/platform/publicUrl'

afterEach(() => vi.unstubAllGlobals())
it('is the file\'s place in public/, or in a build the folder named after its contents', () => {
  expect(publicUrl('fonts/a.ttf')).toBe('/fonts/a.ttf')
  vi.stubGlobal('__PUBLIC_FOLDERS__', { fonts: 'fonts-0000aaaa' })
  expect(publicUrl('fonts/a.ttf')).toBe('/fonts-0000aaaa/a.ttf')
  expect(publicUrl('papers/map.jpg')).toBe('/papers/map.jpg')
})
