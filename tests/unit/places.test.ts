import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { encodePlaces, nearestPlace, parsePlaces, rowsFromGeonames } from '../../src/core/places'

const rows = [
  { name: 'Kathmandu', lat: 27.7172, lon: 85.324 },
  { name: 'Bhaktapur', lat: 27.671, lon: 85.4298 },
]
const index = (r = rows) => parsePlaces(encodePlaces(r))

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

  it('rejects a bad magic or version', () => {
    expect(() => parsePlaces(new TextEncoder().encode('XXXXabcdefgh'))).toThrow()
    const bytes = encodePlaces(rows)
    bytes[4] = 2
    expect(() => parsePlaces(bytes)).toThrow()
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

  it('finds a place across the antimeridian', () => {
    expect(nearestPlace(index([{ name: 'Taveuni', lat: -16.9, lon: -179.98 }]), -16.9, 179.95)).toBe('Taveuni')
  })

  it('gives null for invalid fixes', () => {
    const idx = index([{ name: 'Null Island', lat: 0.001, lon: 0.001 }])
    expect(nearestPlace(idx, 0, 0)).toBeNull()
    expect(nearestPlace(idx, 91, 85)).toBeNull()
    expect(nearestPlace(idx, NaN, 85)).toBeNull()
  })

  it('finds places near the poles across wider longitude gaps', () => {
    const idx = index([{ name: 'Polar', lat: 85, lon: 10.9 }])
    expect(nearestPlace(idx, 85, 12.1)).toBe('Polar') // 11.6 km away, two longitude cells over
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
