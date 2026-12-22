// The stand-in for Promise.withResolvers, which pdf.js needs and Firefox before 121 and Safari before 17.4 lack.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type P = { withResolvers?: <T>() => { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void } }
const target = Promise as unknown as P
const native = Object.getOwnPropertyDescriptor(Promise, 'withResolvers')

beforeEach(() => { vi.resetModules(); delete target.withResolvers })
afterEach(() => { delete target.withResolvers; if (native) Object.defineProperty(Promise, 'withResolvers', native) })

describe('oldBrowsers', () => {
  it('adds a withResolvers that resolves and rejects', async () => {
    await import('../../src/platform/oldBrowsers')
    const a = target.withResolvers!<number>()
    expect(a.promise).toBeInstanceOf(Promise)
    a.resolve(7)
    await expect(a.promise).resolves.toBe(7)
    const b = target.withResolvers!<number>()
    b.reject(new Error('no'))
    await expect(b.promise).rejects.toThrow('no')
    expect(Object.keys(Promise)).not.toContain('withResolvers') // hidden, as the built-in is
  })

  it("leaves the browser's own alone", async () => {
    const own = () => { throw new Error('unused') }
    target.withResolvers = own
    await import('../../src/platform/oldBrowsers')
    expect(target.withResolvers).toBe(own)
  })
})
