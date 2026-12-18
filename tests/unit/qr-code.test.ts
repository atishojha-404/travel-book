import { describe, expect, test } from 'vitest'
import {
  cleanQrCaption, cleanQrLink, qrBoxHeight, qrDefaultWidth, qrModules, qrScanWidth,
  QR_CAPTION_MAX, QR_CAPTION_MM, QR_DEFAULT_CAPTION, QR_INK, QR_LINK_MESSAGE, QR_MAX_CHARS, QR_MIN_W, QR_QUIET,
} from '../../src/core/qrCode'

const linkOf = (n: number) => 'https://example.com/' + 'a'.repeat(n - 20)

describe('constants', () => {
  test('match the spec', () => {
    expect([QR_MAX_CHARS, QR_QUIET, QR_CAPTION_MM, QR_MIN_W, QR_CAPTION_MAX]).toEqual([200, 4, 6, 15, 40])
    expect(QR_DEFAULT_CAPTION).toBe('Scan to watch')
    expect(QR_INK).toBe('#1a1a1a')
    expect(QR_LINK_MESSAGE).toBe('Paste a link that starts with https:// (200 characters at most).')
  })
})

describe('cleanQrLink', () => {
  test('trims and accepts http and https links', () => {
    expect(cleanQrLink('  https://youtu.be/abc  ')).toBe('https://youtu.be/abc')
    expect(cleanQrLink('HTTP://X.CO/a')).toBe('HTTP://X.CO/a')
    expect(cleanQrLink('http://x.co')).toBe('http://x.co')
  })
  test('refuses other schemes, spaces and control characters', () => {
    for (const bad of ['', '   ', 'ftp://x', 'youtu.be/abc', 'https://a b', 'https://a\tb', 'https://x\u0007', 'https://x\u007f', 'https://']) {
      expect(cleanQrLink(bad)).toBeNull()
    }
  })
  test('allows 200 characters at most', () => {
    expect(linkOf(200).length).toBe(200)
    expect(cleanQrLink(linkOf(200))).toBe(linkOf(200))
    expect(cleanQrLink(linkOf(201))).toBeNull()
  })
  test('refuses a link under 200 characters that does not fit the code', () => {
    const link = 'https://example.com/' + 'a'.repeat(120) + 'क'.repeat(40)
    expect(link.length).toBe(180)
    expect(new TextEncoder().encode(link).length).toBeGreaterThan(213)
    expect(cleanQrLink(link)).toBeNull()
  })
})

describe('cleanQrCaption', () => {
  test('blank is no caption', () => {
    expect(cleanQrCaption('  ')).toBeUndefined()
    expect(cleanQrCaption('')).toBeUndefined()
  })
  test('trims and cuts to 40 characters', () => {
    expect(cleanQrCaption('  Scan to watch  ')).toBe('Scan to watch')
    const long = 'abcdefghij'.repeat(4) + 'XYZWV'
    expect(cleanQrCaption(long)).toBe(long.slice(0, 40))
    expect(cleanQrCaption('😀'.repeat(45))).toBe('😀'.repeat(40))
  })
})

describe('sizes', () => {
  test('modules', () => {
    expect(qrModules('https://youtu.be/abc')).toBe(25)
    expect(qrModules(linkOf(200))).toBe(57)
  })
  test('default width keeps modules at least 0.6 mm and never under 30 mm', () => {
    expect(qrDefaultWidth('https://youtu.be/abc')).toBe(30)
    expect(qrDefaultWidth(linkOf(200))).toBe(39)
  })
  test('scan width', () => {
    expect(qrScanWidth(linkOf(200))).toBe(33)
    expect(qrScanWidth('https://youtu.be/abc')).toBe(17)
  })
  test('box height adds the caption strip', () => {
    expect(qrBoxHeight(30, 'x')).toBe(36)
    expect(qrBoxHeight(30)).toBe(30)
    expect(qrBoxHeight(30, '')).toBe(30)
  })
})
