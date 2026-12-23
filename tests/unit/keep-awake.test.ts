// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepAwake } from '../../src/platform/keepAwake'

const tick = () => new Promise((r) => setTimeout(r))
afterEach(() => { Reflect.deleteProperty(navigator, 'wakeLock'); Reflect.deleteProperty(document, 'visibilityState') })
const lock = () => {
  const release = vi.fn(async () => {}), request = vi.fn(async () => ({ release }))
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
  return { release, request }
}
const seen = (v: string) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }

describe('keepAwake', () => {
  it('keeps the screen on until let go', async () => {
    const l = lock(), stop = keepAwake()
    await tick(); expect(l.request).toHaveBeenCalledWith('screen')
    stop(); await tick(); expect(l.release).toHaveBeenCalledTimes(1)
    seen('visible'); await tick(); expect(l.request).toHaveBeenCalledTimes(1)
  })
  it('asks again when the page comes back, as leaving it ends the first', async () => {
    const l = lock(), stop = keepAwake()
    await tick(); seen('hidden'); await tick(); expect(l.request).toHaveBeenCalledTimes(1)
    seen('visible'); await tick(); expect(l.request).toHaveBeenCalledTimes(2)
    stop()
  })
  it('let go before the browser has answered, it is let go then', async () => {
    const l = lock(); keepAwake()(); await tick()
    expect(l.release).toHaveBeenCalledTimes(1)
  })
  it('does nothing where there is no such thing, or it is refused', async () => {
    keepAwake()()
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { throw new DOMException('no', 'NotAllowedError') } }, configurable: true })
    const stop = keepAwake(); await tick(); stop()
  })
})
