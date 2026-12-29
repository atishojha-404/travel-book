import { describe, expect, test } from 'vitest'
import { correctedTime, dayOf, groupByDay, type MediaItem } from '../../src/core/media'
import { newBook, type Book, type PhotoRef } from '../../src/core/model'
import { History } from '../../src/core/ops'
import { dateFromName, datedItems, setPhotoDays } from '../../src/core/photoDates'
import { parseProject, relink, sameBook, toJson, withPhotos } from '../../src/core/serialize'

const LAST = '2026-12-24' // tomorrow
const from = (name: string) => dateFromName(name, LAST)
const item = (relPath: string, takenAt: string | null = null, extra: Partial<MediaItem> = {}): MediaItem => ({
  id: relPath, relPath, size: relPath.length * 100, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 1600, height: 1200, ...extra,
})
const ref = (i: MediaItem, extra: Partial<PhotoRef> = {}): PhotoRef => ({ id: i.id, relPath: i.relPath, size: i.size, takenAt: i.takenAt, ...extra })
const dates = (items: MediaItem[], photos: PhotoRef[] = [], offsets = {}, picks: string[] = []) => datedItems(items, { photos, picks, cameraOffsetsMin: offsets }, LAST)
const dayMap = (items: MediaItem[], offsets = {}) => Object.fromEntries(items.map((i) => [i.id, dayOf(i, offsets)]))

describe('dateFromName', () => {
  // name, time, and whether the name was given by a camera on taking the photo; every name's day is 5 Nov 2024 unless given.
  const T = '10:23:45'
  test.each<[string, string | null, 'sure' | 'guess', string?]>([
    // Cameras: a known name with a time, a camera's own additions, or a bare date and time.
    ['IMG_20241105_102345.jpg', T, 'sure'], ['IMG_20241105_102345_1.jpg', T, 'sure'], ['IMG_20241105_102345~2.jpg', T, 'sure'], ['IMG_20241105_102345_BURST001.jpg', T, 'sure'],
    ['IMG_20241105_102345_123.jpg', T, 'sure'], ['IMG_20241105_102345123.jpg', T, 'sure'], ['IMG_20241105_102345_HDR.jpg', T, 'sure'], ['IMG_20241105_102345 (1).jpg', T, 'sure'],
    ['IMG_20241105_102345 2.jpg', T, 'sure'], ['IMG20241105102345.jpg', T, 'sure'], ['MVIMG_20241105_102345.jpg', T, 'sure'], ['DSC20241105102345.jpg', T, 'sure'],
    ['DSC_20241105_102345.JPG', T, 'sure'], ['P_20241105_102345.jpg', T, 'sure'], ['P20241105_102345.jpg', T, 'sure'], ['WP_20241105_10_23_45_Pro.jpg', T, 'sure'],
    ['C360_2024-11-05-10-23-45-123.jpg', T, 'sure'], ['20241105_102345.jpg', T, 'sure'], ['2024-11-05 10.23.45.jpg', T, 'sure'], ['2024-11-05T10-23-45.jpg', T, 'sure'],
    ['2024_11_05_10_23_45.jpg', T, 'sure'], ['day 1/IMG_20241105_102345.jpg', T, 'sure'],
    ['IMG_20020101_000000.jpg', '00:00:00', 'sure', '2002-01-01'], ['20000101_000012.jpg', '00:00:12', 'sure', '2000-01-01'],
    // A bare date and time with anything after it is a guess, though its time is one.
    ['20241105_102345(0).jpg', T, 'guess'], ['20241105_102345-1.jpg', T, 'guess'], ['20241105_102345_HDR.jpg', T, 'guess'], ['2024-11-05 10.23.45-1.jpg', T, 'guess'], ['2024-11-05 10.23.45 HDR.jpg', T, 'guess'],
    ['Screenshot_20241105-102345.png', T, 'guess'], ['Screenshot_20241105-102345_Maps.jpg', T, 'guess'], ['Screenshot 2024-11-05 at 10.23.45.png', T, 'guess'],
    ['Screenshot_2024-11-05-10-23-45-123_com.whatsapp.jpg', T, 'guess'], ['Screenshot_20241105_102345_WhatsApp.jpg', T, 'guess'],
    // Everything else: only the day, and only as a guess.
    ...['IMG_20241105_102345-COLLAGE.jpg', 'Copy of IMG_20241105_102345.jpg', 'original_abc_IMG_20241105_102345.jpg', '2024-11-05 IMG_20241105_102345.jpg', 'WIN_20241105_10_23_45_Pro.jpg',
      'PXL_20241105_102345678.jpg', 'PXL_20241105_102345678.MP.jpg', 'PXL_20241105_102345678.PORTRAIT.jpg', 'PXL_20241105_102345678~2.jpg',
      'IMG_20241105.jpg', 'IMG_2024_11_05.jpg', 'Image(20241105).jpg', '20241105.jpg', '2024-11-05 beach.jpg', 'beach 2024-11-05.jpg', 'beach_20241105_2.jpg', '2024.11.05.jpg',
      '2024-11-05-1.jpg', '2024-11-05 (2).jpg', '2024-11-05-0001.jpg', '2024-11-05-1234.jpg', 'download 20241105.jpg', '12345678_20241105.jpg', 'Untitled_20241105-2.jpg',
      'IMG-20241105-WA0003.jpg', 'IMG-20241105-WA0003 (1).jpg', 'IMG-20241105-WA0003~2.jpg', 'IMG-20241105-WA0003-01.jpeg', 'AUD-20241105-WA0001.jpg', 'STK-20241105-WA0003.jpg',
      'WhatsApp Image 2024-11-05 at 10.23.45.jpeg', 'WhatsApp Image 2024-11-05 at 9.03.45 PM (1).jpeg', 'WhatsApp Image 2024-11-05 at 10.23.45_a1b2c3d4.jpg', 'WhatsApp Image 2024-11-05 at 10.23.45_12345678.jpg',
      'Immagine WhatsApp 2024-11-05 ore 10.23.45.jpeg', 'WhatsApp Görsel 2024-11-05 saat 10.23.45.jpg', 'WhatsApp Image 2024-11-05 à 10.23.45.jpeg', 'Изображение WhatsApp 2024-11-05 в 10.23.45.jpg',
      'WhatsApp 图像2024-11-05于10.23.45.jpg', 'WhatsApp-Bild 2024-11-05 um 10.23.45.jpeg', 'WhatsApp Image 2024-11-05 at 10.23.45 PM.jpeg',
      'signal-2024-11-05-102345.jpg', 'signal-2024-11-05-102345_002.jpeg', 'signal-2024-11-05-10-23-45-123.jpg', 'photo_2024-11-05 10.23.45.jpeg', 'photo_2024-11-05_10-23-45.jpg', 'photo_2024-11-05_10-23-45 (2).jpg',
      'viber_image_2024-11-05_10-23-45-123.jpg', 'viber image 2024-11-05 , 10.23.45.jpg', 'KakaoTalk_20241105_102345678.jpg', 'KakaoTalk_Photo_2024-11-05-10-23-45.jpeg', 'LINE_ALBUM_20241105_241105_1.jpg',
      'Skype_Picture_2024_11_05T10_23_45.jpg', 'InShot_20241105_102345123.jpg', 'Collage 2024-11-05 10_23_45.jpg', 'Polish_20241105_102345678.jpg', 'Lightroom_20241105.jpg', 'image-20241105-102345.png',
    ].map((n): [string, null, 'guess'] => [n, null, 'guess']),
    ...['Scan_20250110.jpg', 'Scan 2025-01-10 10.23.45.jpg', 'CamScanner 2025-01-10 10.23.jpg', 'Adobe Scan 2025-01-10.jpg', 'IMG_20250110_0001.jpg'].map((n): [string, null, 'guess', string] => [n, null, 'guess', '2025-01-10']),
    ...['Bildschirmfoto 2024-10-05 um 10.23.45.png', 'Captura de pantalla 2024-10-05 102345.png', 'Captura de Pantalla 2024-10-05 a la(s) 10.23.45.png', 'Capture d’écran 2024-10-05 à 10.23.45.png',
      'Schermafbeelding 2024-10-05 om 10.23.45.png', 'スクリーンショット 2024-10-05 10.23.45.png', 'Screen_Recording_20241005_102345.jpg'].map((n): [string, null, 'guess', string] => [n, null, 'guess', '2024-10-05']),
    ['Snapchat-20111213.jpg', null, 'guess', '2011-12-13'], ['+977 20111213.jpg', null, 'guess', '2011-12-13'],
  ])('%s: time %s, %s', (name, time, sure, day = '2024-11-05') => {
    expect(from(name)).toEqual({ day, ...(time ? { time } : {}), sure: sure === 'sure' })
  })
  test('12-hour screenshot times', () => {
    expect(from('Screenshot 2024-11-05 at 1.23.45 PM.png')?.time).toBe('13:23:45')
    expect(from('Screenshot 2024-11-05 at 12.23.45\u202fAM.png')?.time).toBe('00:23:45')
    expect(from('Screenshot 2024-11-05 at 13.23.45 PM.png')?.time).toBeUndefined()
  })
  test.each([
    'IMG_0001.JPG', 'IMG_20241305_102345.jpg', '20240230.jpg', '2023-02-29 lake.jpg', '19891231.jpg', '20261225.jpg', '20991231.jpg',
    '1720241105.jpg', '202411051.jpg', 'FB_IMG_1699170000000.jpg', 'x20241105y.jpg', '20241105beach.jpg', '555-2024-11-05.jpg', '2024-11-055.jpg',
    '2024-1105.jpg', '2024-11-05 to 2024-11-07.jpg', '20241105999999.jpg', 'order 20241105123.jpg', '', '.jpg', '2024-11-05/IMG_0001.jpg',
    'a20241105.jpg', '1920x1080.png', 'Photo 05-11-24, 10 23 45.jpg', '05112024.jpg', 'photo_123@05-11-2024_10-23-45.jpg', 'mmexport1730800000000.jpg', 'received_20121115123456789.jpeg',
    'received_1012345678901234.jpeg', '20120304567_abcdef_o.jpg', 'IMG_20270101_102345.jpg', '19800101_000012.jpg', 'scan20250110102345.jpg', 'ScreenShot2024_1005_102345.png',
    'CameraZOOM-20241105102345678.jpg', '12_2024_11_05.jpg', '00000IMG_00000_BURST20241105102345678_COVER.jpg',
  ])('not a date: %s', (name) => {
    expect(from(name)).toBeNull()
  })
  test('up to tomorrow, and a real leap day', () => {
    expect(from('IMG-20261224-WA0001.jpg')?.day).toBe('2026-12-24')
    expect(from('2024-02-29.jpg')?.day).toBe('2024-02-29')
    expect(from('19900101.jpg')?.day).toBe('1990-01-01')
  })
  test('the same date twice is one date', () => {
    expect(from('2024-11-05 IMG_20241105_102345.jpg')?.day).toBe('2024-11-05')
  })
  test('a very long name is read quickly', () => {
    const t = performance.now()
    expect(from('2024-'.repeat(20_000) + '.jpg')).toBeNull()
    for (const tail of ['1'.repeat(280), '_1'.repeat(140), '_BURST1'.repeat(40), '(1)'.repeat(90)]) from(`IMG_20241105_102345_${tail}x.jpg`)
    expect(performance.now() - t).toBeLessThan(500)
  })
})

describe('datedItems: the one place days come from', () => {
  const a = item('IMG_0001.JPG', '2024-11-05T09:00:00')
  const z = item('IMG_0009.JPG', '2024-11-08T09:00:00')

  test('a trip with nothing to date is the very same list, and photos keep what their data says', () => {
    const items = [a, z, item('IMG_0003.JPG')]
    expect(dates(items)).toBe(items)
  })
  test('a chat name counts inside the trip, edges included, and is only offered outside it', () => {
    const wa = (d: string) => item(`IMG-${d}-WA0001.jpg`)
    const out = dates([a, z, wa('20241104'), wa('20241105'), wa('20241107'), wa('20241108'), wa('20241109')])
    expect(out.slice(2).map((i) => [i.dated?.day ?? null, i.nameDay ?? null])).toEqual([
      [null, '2024-11-04'], ['2024-11-05', '2024-11-05'], ['2024-11-07', '2024-11-07'], ['2024-11-08', '2024-11-08'], [null, '2024-11-09'],
    ])
    expect(out[3].dated).toEqual({ day: '2024-11-05', from: 'name' })
  })
  test('camera names say how long the trip is too; screenshots and chats do not', () => {
    const out = dates([item('IMG_20241105_080000.jpg'), item('IMG_20241107_080000.jpg'), item('IMG-20241106-WA0001.jpg'),
      item('Screenshot_20241001-102345.png'), item('IMG-20241110-WA0001.jpg')])
    expect(out.map((i) => dayOf(i, {}))).toEqual(['2024-11-05', '2024-11-07', '2024-11-06', null, null])
  })
  test('with no such days at all, every guess counts', () => {
    const out = dates([item('IMG-20241104-WA0001.jpg'), item('IMG-20241109-WA0001.jpg'), item('IMG_0002.JPG')])
    expect(out.map((i) => dayOf(i, {}))).toEqual(['2024-11-04', '2024-11-09', null])
  })
  test('any other name with a date is a guess too: a scan, another chat, a foreign screenshot, a named beach', () => {
    const names = ['Scan_20250110.jpg', 'viber_image_2024-12-24_10-23-45-123.jpg', 'KakaoTalk_20241020_102345678.jpg', 'Bildschirmfoto 2024-10-05 um 10.23.45.png', '2024-12-01 beach.jpg']
    const out = dates([a, z, ...names.map((n) => item(n)), item('2024-11-06 beach.jpg')])
    expect(out.map((i) => dayOf(i, {}))).toEqual(['2024-11-05', '2024-11-08', null, null, null, null, null, '2024-11-06'])
    expect(out.slice(2, 7).every((i) => i.nameDay)).toBe(true)
  })
  test('a guess counts for a photo that is picked, wherever it falls, and makes the trip no longer for the others', () => {
    const wa = ['IMG-20241103-WA0001.jpg', 'IMG-20241103-WA0002.jpg', 'IMG-20241110-WA0003.jpg'].map((n) => item(n))
    const out = dates([a, ...wa], [], {}, [wa[0].id, wa[2].id])
    expect(out.map((i) => dayOf(i, {}))).toEqual(['2024-11-05', '2024-11-03', null, '2024-11-10'])
    expect(out.map((i) => !!i.nameCounts)).toEqual([false, false, false, false])
    // Taking the date away wins over the pick, whatever is still picked.
    expect(dayOf(dates([a, ...wa], [ref(wa[0], { setDay: null })], {}, [wa[0].id])[1], {})).toBeNull()
  })
  test('the trip is measured by the corrected clocks', () => {
    const cam = item('IMG_0001.JPG', '2024-11-05T23:30:00', { camera: 'C' }), wa = item('IMG-20241106-WA0001.jpg')
    expect(dayOf(dates([cam, wa])[1], {})).toBeNull()
    expect(dayOf(dates([cam, wa], [], { C: 60 })[1], {})).toBe('2024-11-06')
  })
  test('takenAt stays what the file says, so a guess is never matched or saved as one', () => {
    const items = [a, item('IMG_20241106_080000.jpg'), item('IMG-20241105-WA0001.jpg')]
    const out = dates(items)
    expect(out.map((i) => i.takenAt)).toEqual(items.map((i) => i.takenAt))
    const book = { ...newBook('T', ''), photos: items.map((i) => ref(i)) }
    expect(withPhotos(book, out)).toBe(book)
    expect(relink(book, out).book).toBe(book)
  })
  test('a day set by hand wins over a guess, also outside the trip, but not over the camera', () => {
    const wa = item('IMG-20241106-WA0001.jpg'), named = item('IMG_20241106_080000.jpg')
    const out = dates([a, z, wa, named], [ref(a, { setDay: '2024-12-01' }), ref(wa, { setDay: '2024-12-24' }), ref(named, { setDay: '2024-11-07' })])
    expect(dayMap(out)).toEqual({ [a.id]: '2024-11-05', [z.id]: '2024-11-08', [wa.id]: '2024-12-24', [named.id]: '2024-11-07' })
    expect(out[2].dated).toEqual({ day: '2024-12-24', from: 'hand' })
    expect(correctedTime(out[3], {})).toBeNull()
    // It does not make the trip longer for the guesses.
    expect(dayOf(dates([a, z, wa, item('IMG-20241220-WA0001.jpg')], [ref(wa, { setDay: '2024-12-24' })])[3], {})).toBeNull()
  })
  test('a date taken away stays away, and the guess is still offered', () => {
    const wa = item('IMG-20241105-WA0001.jpg')
    const out = dates([a, wa], [ref(wa, { setDay: null })])
    expect(out[1].dated).toBeUndefined()
    expect(out[1].nameDay).toBe('2024-11-05')
  })
})

describe('groupByDay with photos without a time', () => {
  test('they come after the timed photos of the day, in name order, and no time is made up', () => {
    const items = dates([item('IMG-20241105-WA0010.jpg'), item('z.jpg', '2024-11-05T20:00:00'), item('IMG-20241105-WA0002.jpg'),
      item('b.jpg', '2024-11-05T08:00:00'), item('IMG_20241105_120000.jpg'), item('none.jpg')])
    const [day, undated] = groupByDay(items, {})
    expect(day.items.map((i) => i.id)).toEqual(['b.jpg', 'IMG_20241105_120000.jpg', 'z.jpg', 'IMG-20241105-WA0002.jpg', 'IMG-20241105-WA0010.jpg'])
    expect(undated).toMatchObject({ date: 'undated', items: [{ id: 'none.jpg' }] })
    expect(correctedTime(items[0], {})).toBeNull()
    expect(correctedTime(items[4], {})?.toISOString()).toBe('2024-11-05T12:00:00.000Z')
  })
  test('a day of only such photos is a day', () => {
    const items = dates([item('a.jpg', '2024-11-05T08:00:00'), item('c.jpg', '2024-11-07T08:00:00'), item('IMG-20241106-WA0010.jpg')])
    expect(groupByDay(items, {}).map((d) => [d.day, d.date])).toEqual([[1, '2024-11-05'], [2, '2024-11-06'], [3, '2024-11-07']])
  })
})

describe('setPhotoDays', () => {
  const items = [item('a.jpg'), item('b.jpg'), item('IMG-20241105-WA0001.jpg')]
  const book: Book = { ...newBook('T', ''), photos: items.map((i) => ref(i)), picks: ['b.jpg'] }
  test('sets the day and picks the photos, in one undo step', () => {
    const h = new History(book)
    h.apply(setPhotoDays(new Map([['a.jpg', '2024-11-05'], ['b.jpg', '2024-11-05'], ['gone.jpg', '2024-11-05']])))
    expect(h.current.photos.map((p) => p.setDay)).toEqual(['2024-11-05', '2024-11-05', undefined])
    expect(h.current.picks).toEqual(['b.jpg', 'a.jpg'])
    h.undo()
    expect(h.current).toBe(book)
  })
  test('takes a date away with the pick, noting it only where a guess would come back', () => {
    const on = setPhotoDays(new Map([['a.jpg', '2024-11-05'], [items[2].id, '2024-11-06']]))(book)
    const off = setPhotoDays(new Map([['a.jpg', null], [items[2].id, null]]))(on)
    expect(off.picks).toEqual(['b.jpg'])
    expect('setDay' in off.photos[0]).toBe(false)
    expect(off.photos[2].setDay).toBeNull()
  })
  test('undefined goes back to what the name says, picked', () => {
    const off = setPhotoDays(new Map([[items[2].id, null]]))(book)
    const back = setPhotoDays(new Map([[items[2].id, undefined]]))(off)
    expect('setDay' in back.photos[2]).toBe(false)
    expect(back.picks).toContain(items[2].id)
  })
  test('nothing to do is the same book', () => {
    expect(setPhotoDays(new Map())(book)).toBe(book)
    const on = setPhotoDays(new Map([['b.jpg', '2024-11-05']]))(book)
    expect(setPhotoDays(new Map([['b.jpg', '2024-11-05']]))(on)).toBe(on)
  })
})

describe('days set by hand in the book file', () => {
  const p = (relPath: string, size: number, extra: object = {}) => ({ id: relPath, relPath, size, takenAt: null, ...extra })
  const saved = (photos: object[]) => toJson({ ...newBook('T', ''), photos: photos as PhotoRef[] })
  test('are kept through save and open, and bad ones are dropped alone', () => {
    const bad = ['2024-02-30', '2024-1-5', '1066-10-14', '9999-01-01', '2024-11-05T10:00:00', '', 5, {}, 'x'.repeat(50), '<b>']
    const { book } = parseProject(saved([p('a', 1, { setDay: '2024-11-05' }), p('b', 2, { setDay: null }), ...bad.map((setDay, i) => p(`bad${i}`, 3, { setDay }))]))
    expect(book.photos.slice(0, 2).map((x) => x.setDay)).toEqual(['2024-11-05', null])
    for (const x of book.photos.slice(2)) expect('setDay' in x).toBe(false)
    expect(sameBook(parseProject(toJson(book)).book, book)).toBe(true)
  })
  test('follow a photo that is renamed or moved, or whose size changed', () => {
    const { book } = parseProject(saved([p('a.jpg', 10, { setDay: '2024-11-05' }), p('b.jpg', 20, { setDay: null }), p('gone.jpg', 30, { setDay: '2024-11-06' })]))
    const moved = [{ ...item('sub/a.jpg'), size: 10 }, { ...item('b.jpg'), size: 21 }]
    const linked = withPhotos(relink(book, moved).book, moved)
    expect(linked.photos.map((x) => [x.id, x.setDay])).toEqual([['sub/a.jpg', '2024-11-05'], ['b.jpg', null], ['gone.jpg', '2024-11-06']])
  })
  test('follow a photo without a date of its own that is renamed, found by its exact size', () => {
    const { book } = parseProject(saved([p('a.jpg', 1234, { setDay: '2024-11-05' }), p('b.jpg', 20)]))
    const r = relink({ ...book, picks: ['a.jpg'] }, [{ ...item('lake.jpg'), size: 1234 }, { ...item('b.jpg'), size: 20 }])
    expect(r.relinked).toEqual([{ from: 'a.jpg', to: 'lake.jpg' }])
    expect(r.book.photos[0]).toEqual({ id: 'lake.jpg', relPath: 'lake.jpg', size: 1234, takenAt: null, setDay: '2024-11-05' })
    expect(r.book.picks).toEqual(['lake.jpg'])
  })
  test('withPhotos keeps them when a photo is brought up to date', () => {
    const { book } = parseProject(saved([p('a.jpg', 10, { setDay: '2024-11-05' })]))
    expect(withPhotos(book, [{ ...item('a.jpg'), size: 11 }]).photos[0]).toEqual({ id: 'a.jpg', relPath: 'a.jpg', size: 11, takenAt: null, setDay: '2024-11-05' })
  })
  test('two photos with the same day set by hand never match each other', () => {
    const { book } = parseProject(saved([p('a.jpg', 10, { setDay: '2024-11-05' }), p('b.jpg', 10, { setDay: '2024-11-05' })]))
    const r = relink(book, dates([{ ...item('IMG-20241105-WA0001.jpg'), size: 10 }]))
    expect(r.ambiguous).toEqual(['a.jpg', 'b.jpg'])
    expect(r.relinked).toEqual([])
  })
})

describe('photos of several people', () => {
  const p = (relPath: string, takenAt: string | null, from?: string): MediaItem => ({ id: relPath, relPath, size: 1, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 1, height: 1, ...(from ? { from } : {}) })
  const chat = (day: number, from?: string) => p(`${from ?? ''}IMG-2024110${day}-WA0001.jpg`, null, from), camera = (day: string, from?: string) => p(`${from ?? ''}${day}.jpg`, `${day}T10:00:00`, from)
  const days = (items: MediaItem[]) => datedItems(items, { photos: [], picks: [], cameraOffsetsMin: {} }).map((i) => i.dated?.day.slice(8) ?? i.takenAt?.slice(8, 10) ?? null)
  const mine = [4, 5, 6, 7].map((d) => chat(d))
  test('a friend\'s camera takes no day from the owner\'s chat photos, right or wrong', () => {
    expect(days([...mine, camera('2024-11-05', 'Ravi/'), camera('2024-11-06', 'Ravi/')])).toEqual(['04', '05', '06', '07', '05', '06'])
    expect(days([...mine, camera('2021-11-05', 'Ravi/')])).toEqual(['04', '05', '06', '07', '05'])
    // Nor gives them one that the owner's own photos don't.
    expect(days([chat(4), camera('2024-11-05'), camera('2024-11-01', 'Ravi/')])).toEqual([null, '05', '01'])
  })
  test('a friend\'s chat photos count in the days of their own photos and of the owner\'s, not of another friend\'s', () => {
    expect(days([camera('2024-11-05'), chat(4, 'Ravi/'), chat(5, 'Ravi/')])).toEqual(['05', null, '05'])
    expect(days([camera('2024-11-05'), camera('2024-11-04', 'Ravi/'), chat(4, 'Ravi/'), chat(5, 'Ravi/'), chat(6, 'Ravi/')])).toEqual(['05', '04', '04', '05', null])
    expect(days([camera('2024-11-05'), camera('2024-11-07', 'Meera/'), chat(7, 'Ravi/')])).toEqual(['05', '07', null])
    expect(days([chat(4), chat(9, 'Ravi/'), camera('2024-11-05', 'Meera/')])).toEqual(['04', '09', '05'])
  })
})
