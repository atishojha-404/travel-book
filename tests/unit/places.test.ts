import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { encodePlaces, nearestPlace, parsePlaces, placeWeight, rowsFromGeonames, type PlaceRow } from '../../src/core/places'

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

  it('round-trips weights and sections', () => {
    const idx = index([
      { name: 'Big', lat: 10, lon: 10, weight: 127 },
      { name: 'Quarter', lat: 10.1, lon: 10, weight: 127, section: true },
      { name: 'Small', lat: 10.2, lon: 10, weight: 40 },
      { name: 'Plain', lat: 10.3, lon: 10 },
    ])
    const found = [...Array(idx.count).keys()].map((i) => [idx.nameAt(i), idx.weight[i], idx.section(i)])
    expect(found).toEqual([['Big', 127, false], ['Quarter', 127, true], ['Small', 40, false], ['Plain', 0, false]])
  })

  it('rejects a bad magic or version', () => {
    expect(() => parsePlaces(new TextEncoder().encode('XXXXabcdefgh'))).toThrow()
    const bytes = encodePlaces(rows)
    bytes[4] = 4
    expect(() => parsePlaces(bytes)).toThrow()
  })

  it('rejects older files, whose byte per place means something else', () => {
    const bytes = encodePlaces(rows)
    expect(new DataView(bytes.buffer).getUint32(4, true)).toBe(3)
    for (const old of [1, 2]) {
      bytes[4] = old
      expect(() => parsePlaces(bytes)).toThrow('Unsupported place file version')
    }
  })
})

describe('placeWeight', () => {
  it('is 16 steps for each power of ten of the population, from 0 to 127', () => {
    expect(placeWeight(0)).toBe(0)
    expect(placeWeight(-5)).toBe(0)
    expect(placeWeight(1)).toBe(0)
    expect(placeWeight(10)).toBe(16)
    expect(placeWeight(300)).toBe(40)
    expect(placeWeight(10_000)).toBe(64)
    expect(placeWeight(3_000_000)).toBe(104)
    expect(placeWeight(5e10)).toBe(127)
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

  it('finds a place across the antimeridian', () => { // 7.5 km away, so a town of 10,000
    expect(nearestPlace(index([{ name: 'Taveuni', lat: -16.9, lon: -179.98, weight: placeWeight(10_000) }]), -16.9, 179.95)).toBe('Taveuni')
  })

  it('finds a very large city 24 km away across the antimeridian, from either side', () => {
    const dLon = 24 / 111.195 // on the equator
    const east = index([{ name: 'Metropolis', lat: 0.001, lon: -180 + dLon / 2, weight: placeWeight(5_000_000) }])
    expect(nearestPlace(east, 0.001, 180 - dLon / 2)).toBe('Metropolis')
    const west = index([{ name: 'Metropolis', lat: 0.001, lon: 180 - dLon / 2, weight: placeWeight(5_000_000) }])
    expect(nearestPlace(west, 0.001, -180 + dLon / 2)).toBe('Metropolis')
  })

  it('gives null for invalid fixes', () => {
    const idx = index([{ name: 'Null Island', lat: 0.001, lon: 0.001 }])
    expect(nearestPlace(idx, 0, 0)).toBeNull()
    expect(nearestPlace(idx, 91, 85)).toBeNull()
    expect(nearestPlace(idx, NaN, 85)).toBeNull()
  })

  it('finds places near the poles across wider longitude gaps', () => {
    const idx = index([{ name: 'Polar', lat: 85, lon: 10.9, weight: placeWeight(100_000) }])
    expect(nearestPlace(idx, 85, 12.1)).toBe('Polar') // 11.6 km away, two longitude cells over
  })
})

describe('far north', () => {
  it('finds a very large city 24 km away at 80 degrees, two longitude cells over on either side', () => {
    const dLon = 24 / (111.195 * Math.cos(80 * Math.PI / 180)) // about 1.24 degrees
    const idx = index([{ name: 'Metropolis', lat: 80, lon: 11.5, weight: placeWeight(5_000_000) }])
    for (const lon of [11.5 - dLon, 11.5 + dLon]) expect(nearestPlace(idx, 80, lon)).toBe('Metropolis')
    const edge = index([{ name: 'Metropolis', lat: 80, lon: 10.9, weight: placeWeight(5_000_000) }])
    expect(nearestPlace(edge, 80, 10.9 + dLon)).toBe('Metropolis') // from cell 12 to cell 10
  })
})

describe('choosing among nearby places', () => {
  // 1 degree of latitude is about 111.2 km, so these sit due north of the fix at the given distances
  const north = (km: number) => km / 111.195
  const at = (name: string, km: number, people: number, section = false): PlaceRow =>
    ({ name, lat: north(km), lon: 30, weight: placeWeight(people), section })
  const pick = (...r: PlaceRow[]) => nearestPlace(index(r), 0.0001, 30)

  it('prefers a small town close by over a city far off', () => {
    expect(pick(at('Town', 1, 8_000), at('City', 14, 500_000))).toBe('Town')
  })

  it('prefers a city over a small suburb that is nearer', () => {
    expect(pick(at('Suburb', 2, 15_000), at('City', 4, 2_000_000))).toBe('City')
  })

  it('weighs people against the square of the distance plus half a kilometre', () => {
    // 10,000 / 1.5² = 4,444 against 100,000 / (km + 0.5)², equal at 4.24 km
    expect(pick(at('Town', 1, 10_000), at('City', 4, 100_000))).toBe('City')
    expect(pick(at('Town', 1, 10_000), at('City', 4.5, 100_000))).toBe('Town')
  })

  it('uses a section of a city only when no town is in reach', () => {
    const quarter = at('Quarter', 0.2, 900_000, true)
    expect(pick(quarter, at('Village', 6, 300))).toBe('Village')
    expect(pick(quarter, at('Village', 8, 300))).toBe('Quarter')
    expect(pick(quarter)).toBe('Quarter')
  })

  it('chooses among sections by the same score, within the same reach', () => {
    expect(pick(at('Lane', 1, 1_000, true), at('Borough', 2, 500_000, true))).toBe('Borough')
    expect(pick(at('Lane', 8, 1_000, true))).toBeNull()
  })

  it.each([
    [300, 7], [9_000, 7],
    [10_000, 12], [90_000, 12],
    [100_000, 15], [2_500_000, 15],
    [3_000_000, 25], [20_000_000, 25],
  ])('lets a place of %i people name photos up to %i km away', (people, km) => {
    expect(pick(at('Place', km - 0.1, people))).toBe('Place')
    expect(pick(at('Place', km + 0.1, people))).toBeNull()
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
  const line = (name: string, code: string, pop: number, lat = 10) =>
    [1, name, name, '', lat, 10, 'P', code, '', '', '', '', '', '', pop].join('\t')
  it('gives each place the weight of its population', () => {
    const out = rowsFromGeonames([line('Big', 'PPL', 2_100_000), line('Tiny', 'PPLA', 600)].join('\n'))
    expect(out.map((r) => r.weight)).toEqual([placeWeight(2_100_000), placeWeight(600)])
  })
  it.each([
    ['PPLC', 200_000], ['PPLA', 50_000], ['PPLA2', 5_000], ['PPLA3', 5_000], ['PPLA4', 2_000],
    ['PPL', 300], ['PPLX', 300], ['', 300],
  ])('takes an unknown population from the feature code (%s: %i)', (code, people) => {
    expect(rowsFromGeonames(line('Somewhere', code, 0))[0].weight).toBe(placeWeight(people))
  })
  it('marks the sections of a city', () => {
    const out = rowsFromGeonames([line('Quarter', 'PPLX', 500), line('Town', 'PPL', 500)].join('\n'))
    expect(out.map((r) => r.section)).toEqual([true, false])
  })
  it('keeps the town when a section shares its name and spot, whichever comes first', () => {
    const pair = [line('Twin', 'PPLX', 90_000, 10.001), line('Twin', 'PPL', 4_000)]
    for (const lines of [pair, [...pair].reverse()]) {
      expect(rowsFromGeonames(lines.join('\n'))).toEqual([{ name: 'Twin', lat: 10, lon: 10, weight: placeWeight(4_000), section: false }])
    }
  })
  it('trusts a known population over a stand-in when merging', () => {
    const pair = [line('Twin', 'PPLA', 0, 10.001), line('Twin', 'PPL', 11_520)]
    for (const lines of [pair, [...pair].reverse()]) {
      expect(rowsFromGeonames(lines.join('\n')).map((r) => r.weight)).toEqual([placeWeight(11_520)])
    }
  })
  it('keeps the larger stand-in when neither population is known, whichever comes first', () => {
    const pair = [line('Twin', 'PPLA', 0, 10.001), line('Twin', 'PPL', 0)]
    for (const lines of [pair, [...pair].reverse()]) {
      expect(rowsFromGeonames(lines.join('\n'))).toEqual([{ name: 'Twin', lat: 10.001, lon: 10, weight: placeWeight(50_000), section: false }])
    }
  })
  it('corrects the rows GeoNames has wrong, by their id', () => {
    const row = (id: number, name: string, lat: number, lon: number) =>
      [id, name, name, '', lat, lon, 'P', 'PPLA3', '', '', '', '', '', '', 0].join('\t')
    const out = rowsFromGeonames([
      row(2262912, 'Sintra', 38.4757, -9.38833), row(1283617, 'Bhaktapur', 27.67298, 85.43005), row(5, 'Bhaktapur', 10, 10),
    ].join('\n'))
    expect(out[0]).toEqual({ name: 'Sintra', lat: 38.801, lon: -9.3783, weight: placeWeight(5_000), section: false })
    expect(out[1]).toEqual({ name: 'Bhaktapur', lat: 27.67298, lon: 85.43005, weight: placeWeight(80_000), section: false })
    expect(out[2]).toEqual({ name: 'Bhaktapur', lat: 10, lon: 10, weight: placeWeight(5_000), section: false })
  })
  it('drops historical capitals', () => {
    expect(rowsFromGeonames(line('Old Capital', 'PPLCH', 5_000))).toEqual([])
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
