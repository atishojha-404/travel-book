// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TouchProvider, useTouch } from '../../src/ui/touch'

const Show = () => <output>{String(useTouch())}</output>
const shown = () => screen.getByRole('status').textContent
const press = (pointerType: string) => act(() => { window.dispatchEvent(new PointerEvent('pointerdown', { pointerType, bubbles: true })) })
const coarse = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches, addEventListener() {}, removeEventListener() {} }))
afterEach(cleanup)

describe('useTouch', () => {
  it('is false without a provider', () => { render(<Show />); press('touch'); expect(shown()).toBe('false') })
  it('goes by what was used last; a pen changes nothing', () => {
    coarse(false)
    render(<TouchProvider><Show /></TouchProvider>)
    expect(shown()).toBe('false')
    press('touch'); expect(shown()).toBe('true')
    press('pen'); expect(shown()).toBe('true')
    press('mouse'); expect(shown()).toBe('false')
    press('pen'); expect(shown()).toBe('false')
  })
  it('starts true where a finger is the main way to point', () => {
    coarse(true)
    render(<TouchProvider><Show /></TouchProvider>)
    expect(shown()).toBe('true')
  })
})
