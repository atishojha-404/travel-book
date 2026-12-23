import { beforeEach, describe, expect, it, vi } from 'vitest'

const load = async () => (await import('../../src/platform/keepStorage')).askToKeepStorage
beforeEach(() => { vi.resetModules() })

describe('askToKeepStorage', () => {
  it('asks once, at once (the browser wants the click), however often it is called', async () => {
    const persist = vi.fn(async () => true)
    vi.stubGlobal('navigator', { storage: { persist } })
    const ask = await load()
    const first = ask()
    expect(persist).toHaveBeenCalledTimes(1)
    expect(await Promise.all([first, ask()])).toEqual([true, true])
    expect(persist).toHaveBeenCalledTimes(1)
  })
  it.each([
    ['a refusal', { storage: { persist: async () => false } }],
    ['a failure', { storage: { persist: async () => { throw new TypeError('no') } } }],
    ['a throw', { storage: { persist: () => { throw new TypeError('no') } } }],
    ['a browser without it', { storage: {} }],
    ['no storage at all (not https)', {}],
  ])('%s changes nothing else', async (_n, navigator) => {
    vi.stubGlobal('navigator', navigator)
    await expect((await load())()).resolves.toBe(false)
  })
})
