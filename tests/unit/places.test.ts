import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { encodePlaces, nearestPlace, parsePlaces, placeTier, rowsFromGeonames, type PlaceRow } from '../../src/core/places'

const rows = [
  { name: 'Kathmandu', lat: 27.7172, lon: 85.324 },
  { name: 'Bhaktapur', lat: 27.671, lon: 85.4298 },
]
const index = (r: PlaceRow[] = rows) => parsePlaces(encodePlaces(r))

describe('place file', () => {
  it('round-trips names and coordinates', () => {
    const idx = index()
    expect(idx.count).toBe(2)
    const found = [...Array(idx.count).keys()].map((i) => ({ name: idx.nameAt(i), lat: idx.lat[i] / 1e4, lon: idx.lon[i] / 1e4 }))
    for (const r of rows) {
      const f = found.find((x) => x.name === r.name)!
      expect(f.lat).toBeCloseTo(r.lat, 4)
      expect(f.lon).toBeCloseTo(r.lon, 4)
    }
  })

  it('round-trips population tiers', () => {
    const idx = index([{ name: 'Big', lat: 10, lon: 10, tier: 6 }, { name: 'Small', lat: 10.1, lon: 10, tier: 2 }])
    const tierOf = (n: string) => idx.tier[[...Array(idx.count).keys()].find((i) => idx.nameAt(i) === n)!]
    expect(tierOf('Big')).toBe(6)
    expect(tierOf('Small')).toBe(2)
  })

  it('rejects a bad magic or version', () => {
    expect(() => parsePlaces(new TextEncoder().encode('XXXXabcdefgh'))).toThrow()
    const bytes = encodePlaces(rows)
    bytes[4] = 3
    expect(() => parsePlaces(bytes)).toThrow()
  })

  it('rejects version-1 files, which have no population tiers', () => {
    const bytes = encodePlaces(rows)
    expect(new DataView(bytes.buffer).getUint32(4, true)).toBe(2)
    bytes[4] = 1
    expect(() => parsePlaces(bytes)).toThrow('Unsupported place file version')
  })
})

describe('placeTier', () => {
  it('is the order of magnitude of the population, from 0 to 9', () => {
    expect(placeTier(0)).toBe(0)
    expect(placeTier(-5)).toBe(0)
    expect(placeTier(9)).toBe(0)
    expect(placeTier(10)).toBe(1)
    expect(placeTier(9_999)).toBe(3)
    expect(placeTier(10_000)).toBe(4)
    expect(placeTier(2_100_000)).toBe(6)
    expect(placeTier(5e10)).toBe(9)
  })
})

describe('nearestPlace', () => {
  it('picks the nearest place within range', () => {
    expect(nearestPlace(index(), 27.7, 85.33)).toBe('Kathmandu')
    expect(nearestPlace(index(), 27.672, 85.42)).toBe('Bhaktapur')
  })

  it('gives null when nothing is within 15 km', () => {
    // about 20 km north of Kathmandu, still far from Bhaktapur
    expect(nearestPlace(index(), 27.7172 + 0.18, 85.324)).toBeNull()
  })

  it('finds a place across a cell edge', () => {
    expect(nearestPlace(index([{ name: 'Edge', lat: 27.999, lon: 85 }]), 28.001, 85)).toBe('Edge')
  })

  it('finds a place across the antimeridian', () => { // 7.5 km away, so a tier-4 town
    expect(nearestPlace(index([{ name: 'Taveuni', lat: -16.9, lon: -179.98, tier: 4 }]), -16.9, 179.95)).toBe('Taveuni')
  })

  it('gives null for invalid fixes', () => {
    const idx = index([{ name: 'Null Island', lat: 0.001, lon: 0.001 }])
    expect(nearestPlace(idx, 0, 0)).toBeNull()
    expect(nearestPlace(idx, 91, 85)).toBeNull()
    expect(nearestPlace(idx, NaN, 85)).toBeNull()
  })

  it('finds places near the poles across wider longitude gaps', () => {
    const idx = index([{ name: 'Polar', lat: 85, lon: 10.9, tier: 5 }])
    expect(nearestPlace(idx, 85, 12.1)).toBe('Polar') // 11.6 km away, two longitude cells over
  })
})

describe('choosing among nearby places', () => {
  // 1 degree of latitude is about 111.2 km, so these sit due north of the fix at the given distances
  const north = (km: number) => km / 111.195
  const at = (name: string, km: number, tier: number) => ({ name, lat: north(km), lon: 30, tier })

  it('prefers a big city 4 km away over a small town 3.5 km away', () => {
    const idx = index([at('Town', 3.5, 3), at('City', 4, 6)])
    expect(nearestPlace(idx, 0.0001, 30)).toBe('City')
  })

  it('only looks a little past the nearest place', () => {
    // nearest at 1 km, so the window is max(2, 6) = 6 km: a city at 8 km is not a candidate
    const idx = index([at('Hamlet', 1, 2), at('City', 8, 6)])
    expect(nearestPlace(idx, 0.0001, 30)).toBe('Hamlet')
    // nearest at 6 km, window max(12, 11) = 12 km: the city at 11 km wins
    expect(nearestPlace(index([at('Hamlet', 6, 2), at('City', 11, 6)]), 0.0001, 30)).toBe('City')
  })

  it('gives null for a small place 13 km away', () => {
    expect(nearestPlace(index([at('Village', 13, 3)]), 0.0001, 30)).toBeNull()
    expect(nearestPlace(index([at('Village', 6.5, 3)]), 0.0001, 30)).toBe('Village')
  })

  it('lets a tier-4 place reach 12 km and a tier-5 place 15 km', () => {
    expect(nearestPlace(index([at('Town', 11, 4)]), 0.0001, 30)).toBe('Town')
    expect(nearestPlace(index([at('Town', 13, 4)]), 0.0001, 30)).toBeNull()
    expect(nearestPlace(index([at('City', 14, 5)]), 0.0001, 30)).toBe('City')
  })

  it('breaks a tie of tiers towards the nearer place', () => {
    const idx = index([at('Far', 5, 4), at('Near', 3, 4), at('Small', 1, 1)])
    expect(nearestPlace(idx, 0.0001, 30)).toBe('Near')
  })
})

describe('rowsFromGeonames', () => {
  const out = rowsFromGeonames(readFileSync('tests/fixtures/places-sample.txt', 'utf8'))
  it('keeps populated places only', () => {
    expect(out.map((r) => r.name)).not.toContain('Sagarmatha')
    expect(out.map((r) => r.name)).not.toContain('Everest')
  })
  it('keeps accented Latin names', () => {
    expect(out.map((r) => r.name)).toContain('Zürich')
  })
  it('falls back to the ascii name for other scripts', () => {
    expect(out.map((r) => r.name)).not.toContain('काठमाडौं')
    expect(out.filter((r) => r.name === 'Kathmandu')).toHaveLength(2) // the two rows are about 2 km apart
  })
  it('merges same-name places under 1 km, keeping the larger', () => {
    const lukla = out.filter((r) => r.name === 'Lukla')
    expect(lukla).toHaveLength(1)
    expect(lukla[0].lat).toBeCloseTo(27.6896, 4)
  })
  it('gives each place the tier of its population', () => {
    const row = (name: string, pop: number) => [1, name, name, '', 10, 10, 'P', '', '', '', '', '', '', '', pop].join('\t')
    const out = rowsFromGeonames([row('Big', 2_100_000), row('Tiny', 0)].join('\n'))
    expect(out.find((r) => r.name === 'Big')!.tier).toBe(6)
    expect(out.find((r) => r.name === 'Tiny')!.tier).toBe(0)
  })
  it('keeps the larger place whichever order the rows come in', () => {
    const row = (id: number, lat: number, pop: number) =>
      [id, 'Lukla', 'Lukla', '', lat, 86.7314, 'P', '', '', '', '', '', '', '', pop].join('\t')
    const [first] = rowsFromGeonames([row(1, 27.6896, 3500), row(2, 27.6869, 1200)].join('\n'))
    expect(first.lat).toBeCloseTo(27.6896, 4)
  })
  it('drops historical, abandoned and destroyed places', () => {
    for (const n of ['Old Town', 'Ghost Town', 'Lost Village']) expect(out.map((r) => r.name)).not.toContain(n)
  })
  it('drops section names with digits but keeps named neighbourhoods', () => {
    expect(out.map((r) => r.name)).not.toContain('04 Hôtel-de-Ville')
    expect(out.map((r) => r.name)).toContain('Shibuya')
  })
  it('drops numbered city districts such as Paris arrondissements', () => {
    expect(out.map((r) => r.name)).not.toContain('Paris 04 Hôtel-de-Ville')
  })
})
