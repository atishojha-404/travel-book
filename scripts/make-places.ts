// Builds public/places/places.bin.gz from a GeoNames cities500.txt dump (CC BY 4.0, geonames.org).
// Run with `npm run make-places -- path/to/cities500.txt`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'fflate'
import { encodePlaces, rowsFromGeonames } from '../src/core/places.ts'

const input = process.argv[2]
if (!input) {
  console.error('Usage: npm run make-places -- path/to/cities500.txt')
  process.exit(1)
}
const rows = rowsFromGeonames(readFileSync(input, 'utf8'))
const gz = gzipSync(encodePlaces(rows), { level: 9 })
const dir = fileURLToPath(new URL('../public/places/', import.meta.url))
mkdirSync(dir, { recursive: true })
writeFileSync(dir + 'places.bin.gz', gz)
console.log(`${rows.length} places, ${(gz.length / 1024).toFixed(0)} KB`)
