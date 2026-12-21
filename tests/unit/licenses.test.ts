import { describe, expect, test } from 'vitest'
import { collectLicenses, renderLicenses } from '../../scripts/npm-licenses'

describe('NPM-LICENSES.txt (licence notices of the bundled packages)', () => {
  const pkgs = collectLicenses(process.cwd())

  test('covers every runtime dependency and the code they pull in', () => {
    const names = pkgs.map((p) => p.name)
    for (const n of ['react', 'react-dom', 'scheduler', 'pdf-lib', '@pdf-lib/standard-fonts', '@pdf-lib/upng', 'pako', 'tslib', 'exifr', 'fflate', 'idb-keyval', 'harfbuzzjs', 'libheif-js', 'lucide-react', 'pdfjs-dist']) {
      expect(names).toContain(n)
    }
    expect(names).not.toContain('sharp') // dev-only, not shipped
    expect(names).not.toContain('vite')
  })

  test('includes each package\'s own notice text', () => {
    const text = renderLicenses(pkgs)
    expect(text).toMatch(/pdf-lib .*MIT/)
    expect(text).toContain('Permission is hereby granted')
    expect(text).toContain('Apache License') // idb-keyval
    expect(text).toMatch(/lucide-react .*ISC/)
    expect(text).toMatch(/pdfjs-dist .*Apache-2\.0/)
    for (const p of pkgs) expect(p.text.length).toBeGreaterThan(100)
  })
})
