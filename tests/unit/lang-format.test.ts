import { describe, expect, test } from 'vitest'
import { shortDate as todayShortDate } from '../../src/core/dates'
import { dayLine } from '../../src/core/dayLine'
import { chapterDates } from '../../src/core/layout/chapters'
import { distanceLabel } from '../../src/core/layout/dayRoute'
import { formatRange } from '../../src/core/layout/diary'
import { volumeLabel } from '../../src/core/pdf/volumes'
import { copyNameText } from '../../src/core/pdf/plan'
import {
  chapterRange, copyLine, dateRange, dayLineText, dayMonth, km, langOf, LANG_LABEL, LANG_NAME, LANGS, photoMissing,
  shortDate, volumeLine,
} from '../../src/core/lang'
import type { Page } from '../../src/core/model'

describe('languages', () => {
  test('six languages in order, with their labels and names', () => {
    expect(LANGS).toEqual(['en', 'hi', 'ne', 'fr', 'es', 'de'])
    expect(LANGS.map(l => LANG_LABEL[l])).toEqual(['English', 'हिन्दी (Hindi)', 'नेपाली (Nepali)', 'Français (French)', 'Español (Spanish)', 'Deutsch (German)'])
    expect(LANGS.map(l => LANG_NAME[l])).toEqual(['English', 'हिन्दी', 'नेपाली', 'Français', 'Español', 'Deutsch'])
  })
  test('langOf: absent is English', () => {
    expect(langOf({})).toBe('en')
    expect(langOf({ lang: 'fr' })).toBe('fr')
  })
})

// Rows of the spec's Formats table: 5 Nov 2024, Thu 14 Nov 2024, ranges 5–9 Nov / 5 Oct–9 Nov / 30 Dec 2026–2 Jan 2027,
// chapters 3–5 Nov / 30 Oct–2 Nov.
const rows: Record<string, string[]> = {
  en: ['5 Nov', '5 Nov 2024', 'Thu 14 Nov 2024', '5 November 2024', '5 – 9 November 2024', '5 Oct – 9 Nov 2024', '30 Dec 2026 – 2 Jan 2027', '3–5 Nov', '30 Oct – 2 Nov'],
  hi: ['5 नवंबर', '5 नवंबर 2024', 'गुरु 14 नवंबर 2024', '5 नवंबर 2024', '5 – 9 नवंबर 2024', '5 अक्टूबर – 9 नवंबर 2024', '30 दिसंबर 2026 – 2 जनवरी 2027', '3–5 नवंबर', '30 अक्टूबर – 2 नवंबर'],
  ne: ['5 नोभेम्बर', '5 नोभेम्बर 2024', 'बिही 14 नोभेम्बर 2024', '5 नोभेम्बर 2024', '5 – 9 नोभेम्बर 2024', '5 अक्टोबर – 9 नोभेम्बर 2024', '30 डिसेम्बर 2026 – 2 जनवरी 2027', '3–5 नोभेम्बर', '30 अक्टोबर – 2 नोभेम्बर'],
  fr: ['5 nov.', '5 nov. 2024', 'jeu. 14 nov. 2024', '5 novembre 2024', '5 – 9 novembre 2024', '5 oct. – 9 nov. 2024', '30 déc. 2026 – 2 janv. 2027', '3–5 nov.', '30 oct. – 2 nov.'],
  es: ['5 nov', '5 nov 2024', 'jue 14 nov 2024', '5 de noviembre de 2024', '5 – 9 de noviembre de 2024', '5 oct – 9 nov 2024', '30 dic 2026 – 2 ene 2027', '3–5 nov', '30 oct – 2 nov'],
  de: ['5. Nov.', '5. Nov. 2024', 'Do. 14. Nov. 2024', '5. November 2024', '5.–9. November 2024', '5. Okt. – 9. Nov. 2024', '30. Dez. 2026 – 2. Jan. 2027', '3.–5. Nov.', '30. Okt. – 2. Nov.'],
}

for (const lang of LANGS) {
  describe(`formats: ${lang}`, () => {
    test('every row of the Formats table', () => {
      expect([
        dayMonth(lang, '2024-11-05'),
        shortDate(lang, '2024-11-05'),
        dayLineText(lang, '2024-11-14', null),
        dateRange(lang, ['2024-11-05', '2024-11-05']),
        dateRange(lang, ['2024-11-05', '2024-11-09']),
        dateRange(lang, ['2024-10-05', '2024-11-09']),
        dateRange(lang, ['2026-12-30', '2027-01-02']),
        chapterRange(lang, '2024-11-03', '2024-11-05'),
        chapterRange(lang, '2024-10-30', '2024-11-02'),
      ]).toEqual(rows[lang])
    })
    test('chapter across two years is short date – short date', () => {
      expect(chapterRange(lang, '2026-12-30', '2027-01-02')).toBe(`${shortDate(lang, '2026-12-30')} – ${shortDate(lang, '2027-01-02')}`)
    })
  })
}

describe('format details', () => {
  test('French 1er, German full stop, Spanish de, Hindi two-year range', () => {
    expect(dayMonth('fr', '2024-11-01')).toBe('1er nov.')
    expect(dateRange('de', ['2024-11-05', '2024-11-09'])).toBe('5.–9. November 2024')
    expect(dateRange('es', ['2024-11-05', '2024-11-05'])).toBe('5 de noviembre de 2024')
    expect(dateRange('hi', ['2026-12-30', '2027-01-02'])).toBe('30 दिसंबर 2026 – 2 जनवरी 2027')
    expect(chapterRange('de', '2024-11-03', '2024-11-05')).toBe('3.–5. Nov.')
  })
  test('day line heights with each thousands mark', () => {
    expect(dayLineText('fr', '2024-11-14', 4380)).toBe('jeu. 14 nov. 2024 · jusqu\'à 4\u00a0380 m')
    expect(dayLineText('de', '2024-11-14', 4380)).toBe('Do. 14. Nov. 2024 · bis 4.380 m')
    expect(dayLineText('es', '2024-11-14', 4380)).toBe('jue 14 nov 2024 · hasta 4.380 m')
    expect(dayLineText('hi', '2024-11-14', 4380)).toBe('गुरु 14 नवंबर 2024 · 4,380 m तक')
    expect(dayLineText('ne', '2024-11-14', 4380)).toBe('बिही 14 नोभेम्बर 2024 · 4,380 m सम्म')
    expect(dayLineText('fr', '2024-11-14', 999)).toBe('jeu. 14 nov. 2024')
    expect(dayLineText('de', '2024-11-14', 12_345)).toBe('Do. 14. Nov. 2024 · bis 12.350 m')
  })
  test('km with each decimal mark', () => {
    expect(km('fr', 3.4)).toBe('3,4 km'); expect(km('en', 3.4)).toBe('3.4 km')
    expect(km('de', 3.44)).toBe('3,4 km'); expect(km('ne', 3.44)).toBe('3.4 km')
    expect(km('es', 86.4)).toBe('86 km')
  })
  test('copy, volume and photo missing lines', () => {
    expect(copyLine('ne', 'Atish')).toBe('Atishको प्रति')
    expect(copyLine('hi', 'Asha')).toBe('Asha की प्रति')
    expect(copyLine('fr', 'Asha')).toBe('Exemplaire de Asha')
    expect(volumeLine('es', 2, 7, 12)).toBe('Volumen 2 · Días 7–12')
    expect(volumeLine('de', 2, 7, 7)).toBe('Band 2 · Tag 7')
    expect(volumeLine('hi', 3, null, null)).toBe('खंड 3')
    expect(photoMissing('fr')).toBe('Photo manquante')
    expect(photoMissing('ne')).toBe('फोटो भेटिएन')
  })
})

describe('English matches today', () => {
  const dates = ['2024-01-01', '2024-02-29', '2024-11-05', '2024-11-14', '2025-06-30', '2026-12-31', '2027-03-09']
  test('short date, day and month, day line', () => {
    for (const d of dates) {
      expect(shortDate('en', d)).toBe(todayShortDate(d))
      expect(dayMonth('en', d)).toBe(todayShortDate(d).replace(/ \d{4}$/, ''))
      for (const h of [null, 0, 999, 1000, 1004, 1005, 4380, 8848.6, 12_345]) expect(dayLineText('en', d, h)).toBe(dayLine(d, h))
    }
  })
  test('ranges and chapter ranges', () => {
    for (const a of dates) for (const b of dates) {
      if (b < a) continue
      expect(dateRange('en', [a, b])).toBe(formatRange([a, b]))
      expect(`${chapterRange('en', a, b)} · 3 days`).toBe(chapterDates(a, b, 3))
    }
    expect(`${chapterRange('en', '2024-11-03', '2024-11-05')} · 3 days`).toBe(chapterDates('2024-11-03', '2024-11-05', 3))
  })
  test('km, copy line, volume line, photo missing', () => {
    for (const v of [0.5, 3.4, 3.44, 9.96, 10, 86.4, 1234.5]) expect(km('en', v)).toBe(distanceLabel(v))
    expect(copyLine('en', 'Asha')).toBe(copyNameText('Asha'))
    const pages = (days: (number | undefined)[]) => days.map(day => ({ id: 'p', kind: 'content', elements: [], ...(day !== undefined ? { day } : {}) }) as unknown as Page)
    expect(volumeLine('en', 2, 7, 12)).toBe(volumeLabel(2, pages([7, 12])))
    expect(volumeLine('en', 2, 7, 7)).toBe(volumeLabel(2, pages([7])))
    expect(volumeLine('en', 2, null, null)).toBe(volumeLabel(2, pages([undefined])))
    expect(photoMissing('en')).toBe('Photo missing')
  })
})
