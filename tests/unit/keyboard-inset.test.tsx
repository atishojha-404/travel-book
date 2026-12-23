// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useKeyboardInset } from '../../src/ui/useKeyboardInset'

const Show = () => <output>{useKeyboardInset()}</output>
const shown = () => Number(screen.getByRole('status').textContent)
class FakeViewport extends EventTarget { height = 844; offsetTop = 0; scale = 1 }
const real = Object.getOwnPropertyDescriptor(window, 'visualViewport')
const use = (v: FakeViewport | undefined) => Object.defineProperty(window, 'visualViewport', { value: v, configurable: true })
afterEach(() => { cleanup(); if (real) Object.defineProperty(window, 'visualViewport', real); else Reflect.deleteProperty(window, 'visualViewport'); window.innerHeight = 768 })

describe('useKeyboardInset', () => {
  it('is the height the on-screen keyboard covers', () => {
    window.innerHeight = 844
    const v = new FakeViewport(); use(v)
    render(<Show />)
    expect(shown()).toBe(0)
    act(() => { v.height = 500; v.dispatchEvent(new Event('resize')) })
    expect(shown()).toBe(344)
    act(() => { v.offsetTop = 100; v.dispatchEvent(new Event('scroll')) })
    expect(shown()).toBe(244)
  })
  it('is the same when the browser zooms into the field, as iPhones do', () => {
    window.innerHeight = 844
    const v = new FakeViewport(); use(v)
    render(<Show />)
    act(() => { v.scale = 1.25; v.height = 400; v.offsetTop = 60; v.dispatchEvent(new Event('resize')) })
    expect(shown()).toBe(344)
  })
  it('is 0 while the view is zoomed, for a bar that hides, and where it cannot be told', () => {
    window.innerHeight = 844
    const v = new FakeViewport(); use(v)
    render(<Show />)
    act(() => { v.height = 422; v.scale = 2; v.dispatchEvent(new Event('resize')) })
    expect(shown()).toBe(0)
    act(() => { v.height = 800; v.scale = 1; v.dispatchEvent(new Event('resize')) })
    expect(shown()).toBe(0)
    cleanup(); use(undefined); render(<Show />)
    expect(shown()).toBe(0)
  })
})
