import { describe, expect, test } from 'vitest'
import { sunElevation, sunLabel } from '../../src/core/sun'

describe('sun', () => {
  test('midsummer noon in London', () => {
    expect(sunElevation(Date.UTC(2026, 5, 21, 12, 0), 51.5074, -0.1278).deg).toBeCloseTo(62, 0)
  })
  test('Kathmandu dawn is sunrise, its noon is not', () => {
    expect(sunLabel(Date.UTC(2026, 9, 14, 0, 15), 27.7172, 85.324)).toBe('sunrise')
    expect(sunLabel(Date.UTC(2026, 9, 14, 6, 0), 27.7172, 85.324)).toBeNull()
  })
  test('equator dusk at the equinox is sunset', () => {
    expect(sunLabel(Date.UTC(2026, 2, 20, 18, 0), 0, 0)).toBe('sunset')
  })
  test('deep night is no label', () => {
    expect(sunLabel(Date.UTC(2026, 9, 14, 18, 0), 27.7172, 85.324)).toBeNull()
  })
  test('band edges', () => {
    // find a time just inside −4° and just outside by scanning a morning in 1-minute steps
    const at = (deg: number) => {
      for (let m = 0; m < 600; m++) {
        const t = Date.UTC(2026, 9, 13, 22, 0) + m * 60_000
        if (sunElevation(t, 27.7172, 85.324).deg >= deg) return t
      }
      throw new Error('not found')
    }
    expect(sunLabel(at(-4) + 60_000, 27.7172, 85.324)).toBe('sunrise')
    expect(sunLabel(at(-4) - 120_000, 27.7172, 85.324)).toBeNull()
    expect(sunLabel(at(6) + 120_000, 27.7172, 85.324)).toBeNull()
  })
  test('no label on a day the sun does not cross the horizon (Tromsø)', () => {
    // midnight sun: low in the north at 23:30 local, but it never sets
    expect(sunLabel(Date.UTC(2026, 5, 21, 21, 30), 69.65, 18.96)).toBeNull()
    // polar night: the sky brightens near noon, but the sun never rises
    expect(sunLabel(Date.UTC(2026, 11, 21, 10, 30), 69.65, 18.96)).toBeNull()
  })
})
