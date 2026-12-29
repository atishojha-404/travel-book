// Writing photos into the trip folder, where the only copies of someone's photos may be.
import { describe, expect, test, vi } from 'vitest'
import { folderFromFiles, folderFromHandle, NameTaken, photoDirs, PhotoUnreadable, pickFriendFolder } from '../../src/platform/folder'
import { Disk, type Step } from '../fixtures/disk'

const photo = (body: string, name = 'x') => new File([body], name)
const add = (d: Disk, dir: string, name: string, f: File, o?: object) => folderFromHandle(d.handle(), true).addPhoto!(dir, name, f, o)
/** Fails, or does something, at one step of a file. */
const at = (d: Disk, step: Step, what: () => void, name = 'IMG_1.jpg', times = 1) => {
  d.before = (s, p) => { if (s === step && p.endsWith(name) && times-- > 0) what() }
}
const fail = (name: string) => () => { throw new DOMException(name, name) }

describe('where a photo may go', () => {
  test('only below a folder, and never into those of the app or hidden ones', async () => {
    const d = new Disk()
    for (const dir of ['', '/', '.', '..', 'Ravi/..', 'Ravi/../exports', '/Ravi', 'Ravi//x', 'Ravi//', '.ravi', 'Ravi/.x', 'exports', 'Exports', 'STICKERS/x', 'versions/', 'travelbook.json', 'exports.', 'exports ', 'exports\\x', 'exports::$INDEX_ALLOCATION', 'a\u0000']) {
      expect(() => photoDirs(dir), dir).toThrow('may not add photos')
      await expect(add(d, dir, 'a.jpg', photo('x'))).rejects.toThrow('may not add photos')
    }
    expect(photoDirs('Ravi/')).toEqual(['Ravi'])
    expect(photoDirs('रवि/exports')).toEqual(['रवि', 'exports'])
    expect(await d.all()).toEqual({})
  })
  test('only photos and .json files, by a plain name', async () => {
    const d = new Disk()
    for (const name of ['', 'a.exe', 'a.mp4', 'a.html', '.jpg', '.a.jpg', '.json', '../a.jpg', 'x/a.jpg', 'x\\a.jpg', 'a.jpg.', 'a:b.jpg', 'a.jpg/']) await expect(add(d, 'Ravi', name, photo('x')), name).rejects.toThrow('may only add photos')
    expect([await d.all(), d.dirs()]).toEqual([{}, []])
  })
  test('a folder opened read-only has no such way', () => {
    expect(folderFromHandle(new Disk().handle(), false).addPhoto).toBeUndefined()
    expect(folderFromFiles([]).addPhoto).toBeUndefined()
  })
  test('another folder that differs in case only is not taken for it, but further down it is as good', async () => {
    const d = new Disk({ 'ravi/a.jpg': 'mine' })
    await expect(add(d, 'Ravi', 'b.jpg', photo('x'))).rejects.toThrow('"ravi" already')
    expect(await add(new Disk({ 'Ravi/dcim/a.jpg': 'mine' }), 'Ravi/DCIM', 'a.jpg', photo('x'))).toBe('Ravi/dcim/a (2).jpg')
    await expect(add(new Disk({ Ravi: 'a file' }), 'Ravi', 'b.jpg', photo('x'))).rejects.toThrow()
  })
})

describe('never over a file', () => {
  test('a new one is kept whole, also one of several pieces, and the drive is asked for it alone', async () => {
    const d = new Disk(), big = 'abcdefghij'.repeat(1 << 20)
    expect(await add(d, 'Ravi/DCIM/1', 'IMG_1.jpg', photo(big))).toBe('Ravi/DCIM/1/IMG_1.jpg')
    expect((await d.all())['Ravi/DCIM/1/IMG_1.jpg'] === big).toBe(true)
    expect(d.modes).toEqual(['exclusive'])
  })
  test.each([false, true])('a photo of the same name is given a number, also where only the case or an accent differs (drive folds: %s)', async (folds) => {
    const d = new Disk({ 'Ravi/IMG_1.jpg': 'one', 'Ravi/img_1 (2).JPG': 'two', 'Ravi/Zoe\u0308.jpg': 'three' }, folds)
    expect(await add(d, 'Ravi', 'IMG_1.JPG', photo('new'))).toBe('Ravi/IMG_1 (3).JPG')
    expect(await add(d, 'Ravi', 'zo\u00eb.jpg', photo('new'))).toBe('Ravi/zo\u00eb (2).jpg')
    expect(await d.all()).toMatchObject({ 'Ravi/IMG_1.jpg': 'one', 'Ravi/img_1 (2).JPG': 'two', 'Ravi/Zoe\u0308.jpg': 'three' })
  })
  test('nor in the place of a folder so called', async () => {
    expect(await add(new Disk({ 'Ravi/a.jpg/b.jpg': 'one' }), 'Ravi', 'a.jpg', photo('new'))).toBe('Ravi/a (2).jpg')
  })
  test('one that may not have its plain name gets a number at once', async () => {
    const d = new Disk({ 'Ravi/b (2).jpg': 'one' })
    expect(await add(d, 'Ravi', 'a.jpg', photo('new'), { numbered: true })).toBe('Ravi/a (2).jpg')
    expect(await add(d, 'Ravi', 'b.jpg', photo('new'), { numbered: true })).toBe('Ravi/b (3).jpg')
  })
  test('small files, and what must keep its name, are not numbered', async () => {
    const d = new Disk({ 'Ravi/a.jpg': 'one', 'Ravi/a.jpg.json': '{}' })
    await expect(add(d, 'Ravi', 'a.jpg.json', photo('new'))).rejects.toBeInstanceOf(NameTaken)
    await expect(add(d, 'Ravi', 'A.jpg', photo('new'), { exact: true })).rejects.toBeInstanceOf(NameTaken)
    expect(await d.all()).toEqual({ 'Ravi/a.jpg': 'one', 'Ravi/a.jpg.json': '{}' })
  })
  test('an empty one that was left is filled; one that cannot be looked at is left alone', async () => {
    const d = new Disk({ 'Ravi/IMG_1.jpg': '' })
    expect(await add(d, 'Ravi', 'IMG_1.jpg', photo('new'))).toBe('Ravi/IMG_1.jpg')
    const e = new Disk({ 'Ravi/IMG_1.jpg': 'one' })
    at(e, 'read', fail('NotReadableError'))
    expect(await add(e, 'Ravi', 'IMG_1.jpg', photo('new'))).toBe('Ravi/IMG_1 (2).jpg')
    expect(await e.all()).toEqual({ 'Ravi/IMG_1.jpg': 'one', 'Ravi/IMG_1 (2).jpg': 'new' })
  })
  test('the folder is not listed for each photo, and what came since is still seen', async () => {
    const d = new Disk({ 'Ravi/z.jpg': 'z' }), f = folderFromHandle(d.handle(), true)
    let lists = 0
    d.before = (s) => { if (s === 'list') lists++ }
    for (let i = 0; i < 5; i++) await f.addPhoto!('Ravi', 'a.jpg', photo(`${i}`))
    d.put('Ravi/b.jpg', 'theirs')
    expect(await f.addPhoto!('Ravi', 'b.jpg', photo('new'))).toBe('Ravi/b (2).jpg')
    expect(await f.addPhoto!('Ravi', 'A.jpg', photo('new'))).toBe('Ravi/A (6).jpg')
    expect([lists, (await d.all())['Ravi/b.jpg']]).toEqual([1, 'theirs'])
  })
  // The step before which another program puts a file there.
  test.each<Step>(['look', 'make', 'read', 'open', 'write'])('a file that another program puts there before the step "%s" stays as it is', async (step) => {
    const d = new Disk()
    at(d, step, () => d.put('Ravi/IMG_1.jpg', 'theirs'))
    expect(await add(d, 'Ravi', 'IMG_1.jpg', photo('new'))).toBe('Ravi/IMG_1 (2).jpg')
    expect(await d.all()).toEqual({ 'Ravi/IMG_1.jpg': 'theirs', 'Ravi/IMG_1 (2).jpg': 'new' })
  })
  test('a file with something in it is not even opened to be written', async () => {
    const d = new Disk({ 'Ravi/IMG_1.jpg': 'one' }), opened: string[] = []
    d.before = (s, p) => { if (s === 'open') opened.push(p); if (s === 'read' && p.endsWith('IMG_1.jpg')) fail('NotReadableError')() }
    await add(d, 'Ravi', 'IMG_1.jpg', photo('new'))
    let made = false
    d.before = (s, p) => { if (s === 'open') opened.push(p); if (s === 'make') made = true; if (s === 'read' && made && p.endsWith('b.jpg')) { made = false; d.put(p, 'theirs') } }
    await add(d, 'Ravi', 'b.jpg', photo('new'))
    expect(opened).toEqual(['Ravi/IMG_1 (2).jpg', 'Ravi/b (2).jpg'])
  })
  test('one that someone is writing to is left to them', async () => {
    const d = new Disk({ 'Ravi/IMG_1.jpg': '' })
    const theirs = await (await (await d.handle().getDirectoryHandle('Ravi')).getFileHandle('IMG_1.jpg')).createWritable()
    expect(await add(d, 'Ravi', 'IMG_1.jpg', photo('new'))).toBe('Ravi/IMG_1 (2).jpg')
    await theirs.close()
  })
  test('two at once in one window are kept one after the other', async () => {
    const d = new Disk()
    const f = folderFromHandle(d.handle(), true), g = folderFromHandle(d.handle(), true), steps: Step[] = []
    d.before = (s) => { if (s === 'make' || s === 'close') steps.push(s) }
    expect(await Promise.all([f.addPhoto!('Ravi', 'a.jpg', photo('1')), g.addPhoto!('Ravi', 'a.jpg', photo('2'))])).toEqual(['Ravi/a.jpg', 'Ravi/a (2).jpg'])
    expect(steps).toEqual(['make', 'close', 'make', 'close'])
    expect(await d.all()).toEqual({ 'Ravi/a.jpg': '1', 'Ravi/a (2).jpg': '2' })
  })
})

describe('when it goes wrong', () => {
  test.each<Step>(['dir', 'makeDir', 'look', 'make', 'read', 'open', 'write', 'close'])('at the step "%s" nothing stays, not even the folder, and the next one is kept', async (step) => {
    const d = new Disk({ 'a.jpg': 'mine' })
    at(d, step, fail('NotReadableError'), step === 'makeDir' || step === 'dir' ? 'Ravi' : undefined)
    await expect(add(d, 'Ravi/DCIM', 'IMG_1.jpg', photo('new'))).rejects.toThrow('NotReadableError')
    expect([await d.all(), d.dirs()]).toEqual([{ 'a.jpg': 'mine' }, []])
    d.before = () => {}
    expect(await add(d, 'Ravi/DCIM', 'IMG_1.jpg', photo('new'))).toBe('Ravi/DCIM/IMG_1.jpg')
  })
  test('a full drive', async () => {
    const d = new Disk({ 'Ravi/a.jpg': 'mine' })
    d.room = 5 << 20
    await expect(add(d, 'Ravi', 'IMG_1.jpg', photo('x'.repeat(9 << 20)))).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(await d.all()).toEqual({ 'Ravi/a.jpg': 'mine' })
  })
  test('an empty file that was there before stays when it could not be filled', async () => {
    const d = new Disk({ 'Ravi/IMG_1.jpg': '' })
    at(d, 'write', fail('NotReadableError'))
    await expect(add(d, 'Ravi', 'IMG_1.jpg', photo('new'))).rejects.toThrow()
    expect(await d.all()).toEqual({ 'Ravi/IMG_1.jpg': '' })
  })
  test('what another program wrote into it meanwhile is not taken back', async () => {
    const d = new Disk()
    at(d, 'write', () => { d.put('Ravi/IMG_1.jpg', 'theirs'); fail('NotReadableError')() })
    await expect(add(d, 'Ravi', 'IMG_1.jpg', photo('new'))).rejects.toThrow()
    expect(await d.all()).toEqual({ 'Ravi/IMG_1.jpg': 'theirs' })
  })
  test('a browser that lets go of the file a moment later', async () => {
    const d = new Disk()
    let busy = 2
    d.before = (s) => { if (s === 'write') fail('NotReadableError')(); if (s === 'remove' && busy-- > 0) fail('NoModificationAllowedError')() }
    await expect(add(d, 'Ravi', 'IMG_1.jpg', photo('new'))).rejects.toThrow()
    expect([await d.all(), d.dirs()]).toEqual([{}, []])
  })
  test('another window that makes the folder at the same moment', async () => {
    const d = new Disk()
    at(d, 'list', () => d.put('Ravi/a.jpg', 'theirs'), '')
    expect(await add(d, 'Ravi', 'a.jpg', photo('new'))).toBe('Ravi/a (2).jpg')
    expect(await d.all()).toEqual({ 'Ravi/a.jpg': 'theirs', 'Ravi/a (2).jpg': 'new' })
  })
  test('a photo that cannot be read, at once or further on, or is empty', async () => {
    const d = new Disk(), steps: Step[] = []
    d.before = (s) => { steps.push(s) }
    const bad = photo('x'.repeat(9 << 20)), slice = bad.slice.bind(bad)
    let from = 0
    bad.slice = (a, b) => { const s = slice(a, b); if (a! >= from) s.arrayBuffer = async () => fail('NotReadableError')() as never; return s }
    await expect(add(d, 'Ravi', 'IMG_1.jpg', bad)).rejects.toBeInstanceOf(PhotoUnreadable)
    await expect(add(d, 'Ravi', 'IMG_1.jpg', photo(''))).rejects.toThrow('empty')
    expect(steps.filter((s) => s === 'make' || s === 'makeDir')).toEqual([])
    from = 1
    await expect(add(d, 'Ravi', 'IMG_1.jpg', bad)).rejects.toBeInstanceOf(PhotoUnreadable)
    expect(steps).toContain('write')
    expect([await d.all(), d.dirs()]).toEqual([{}, []])
  })
  test.each<Step>(['make', 'open', 'write'])('stopped by the person at the step "%s"', async (step) => {
    const d = new Disk(), c = new AbortController()
    at(d, step, () => c.abort())
    await expect(add(d, 'Ravi', 'IMG_1.jpg', photo('new'), { signal: c.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect([await d.all(), d.dirs()]).toEqual([{}, []])
  })
  test.each([0, 1])('a photo that gives fewer bytes than it has leaves nothing (piece %s)', async (nth) => {
    const d = new Disk(), short = photo('x'.repeat(9 << 20)), slice = short.slice.bind(short)
    let n = 0
    short.slice = (a, b) => (n++ === nth ? slice(a, a! + 4) : slice(a, b))
    await expect(add(d, 'Ravi', 'IMG_1.jpg', short)).rejects.toBeInstanceOf(PhotoUnreadable)
    expect([await d.all(), d.dirs()]).toEqual([{}, []])
  })
  test('one that cannot be looked at for a moment after it was kept is kept; for longer, it is said so', async () => {
    for (const times of [1, 99]) {
      const d = new Disk()
      let closed = false, left = times
      d.before = (s) => { if (s === 'close') closed = true; else if (closed && s === 'read' && left-- > 0) fail('NotReadableError')() }
      const kept = add(d, 'Ravi', 'IMG_1.jpg', photo('new'))
      if (times === 1) expect(await kept).toBe('Ravi/IMG_1.jpg')
      else await expect(kept).rejects.toThrow('It could not be checked after copying.')
      expect(await d.all()).toEqual({ 'Ravi/IMG_1.jpg': 'new' })
    }
  })
  test('one that came out shorter is said to have failed', async () => {
    const d = new Disk()
    let closed = false
    d.before = (s) => { if (s === 'close') closed = true; else if (s === 'read' && closed) d.put('Ravi/IMG_1.jpg', 'ne') }
    await expect(add(d, 'Ravi', 'IMG_1.jpg', photo('new'))).rejects.toThrow('not kept whole')
  })
})

describe('how two folders lie', () => {
  test('the same, holding, inside, or neither', async () => {
    const d = new Disk({ 'trips/Goa/Ravi/DCIM/a.jpg': 'x', 'Meera/b.jpg': 'y' }), root = d.handle()
    const go = async (path: string) => { let h = root; for (const s of path.split('/').filter(Boolean)) h = await h.getDirectoryHandle(s); return folderFromHandle(h, true) }
    const trip = await go('trips/Goa')
    expect(await trip.relation!(await go('trips/Goa'))).toBe('same')
    expect(await trip.relation!(await go('trips'))).toBe('holds')
    expect(await trip.relation!(await go('trips/Goa/Ravi/DCIM'))).toEqual({ inside: 'Ravi/DCIM/' })
    expect(await trip.relation!(await go('Meera'))).toBeNull()
    expect(await trip.relation!(folderFromFiles([]))).toBeNull()
  })
  test('all names in the top of the trip folder are told, whatever they are', async () => {
    const d = new Disk({ 'a.jpg': 'x', '.hidden': 'x', 'exports/b.png': 'x', 'Ravi/DCIM/c.jpg': 'x' })
    expect((await folderFromHandle(d.handle(), false).topNames!()).sort()).toEqual(['.hidden', 'Ravi', 'a.jpg', 'exports'])
  })
  test('a friend\'s folder is chosen only to be read, and apart from the trip\'s', async () => {
    const show = vi.fn(async () => new Disk().handle('Ravi'))
    vi.stubGlobal('window', { showDirectoryPicker: show })
    const f = await pickFriendFolder()
    expect(show).toHaveBeenCalledWith({ id: 'friend', mode: 'read' })
    expect([f.name, f.canWrite, f.addPhoto]).toEqual(['Ravi', false, undefined])
  })
})

test('a folder whose accents are written the other way is the one that was named', async () => {
  const d = new Disk({ 'Jose\u0301/a.jpg': 'his' }), f = folderFromHandle(d.handle(), true)
  await f.addPhoto!('Jos\u00e9', 'b.jpg', new File(['x'], 'b.jpg'))
  expect(Object.keys(await d.all()).sort()).toEqual(['Jose\u0301/a.jpg', 'Jose\u0301/b.jpg'])
})
