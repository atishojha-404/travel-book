// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ArrangementProvider, arrangementFor, useArrangement } from '../../src/ui/arrangement'

const Show = () => { const a = useArrangement(); return <><output>{`${a.size} ${a.sideways ? 'sideways' : 'upright'}`}</output><input aria-label="field" /><input aria-label="next field" /></> }
const shown = () => screen.getByRole('status').textContent
const size = (w: number, h: number) => act(() => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true, writable: true })
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true, writable: true })
  window.dispatchEvent(new Event('resize'))
})

describe('arrangementFor', () => {
  it('goes by the room there is', () => {
    expect(arrangementFor(1200, 500)).toEqual({ size: 'wide', sideways: true })
    expect(arrangementFor(1199, 800).size).toBe('medium')
    expect(arrangementFor(700, 1000)).toEqual({ size: 'medium', sideways: false })
    expect(arrangementFor(699, 1000).size).toBe('small')
    expect(arrangementFor(1400, 499).size).toBe('small')
    expect(arrangementFor(844, 390)).toEqual({ size: 'small', sideways: true })
  })
  it('is wide when the size cannot be measured', () => {
    expect(arrangementFor(0, 0).size).toBe('wide')
    expect(arrangementFor(NaN, 800).size).toBe('wide')
  })
})

describe('ArrangementProvider', () => {
  beforeEach(() => { size(1440, 900) })
  afterEach(() => { cleanup(); size(1024, 768) })

  it('is wide without a provider', () => {
    size(390, 844)
    render(<Show />)
    expect(shown()).toBe('wide sideways')
  })
  it('follows the window and marks the document for the styles', () => {
    render(<ArrangementProvider><Show /></ArrangementProvider>)
    expect(shown()).toBe('wide sideways')
    size(390, 844)
    expect(shown()).toBe('small upright')
    expect(document.documentElement.dataset.size).toBe('small')
    expect(document.documentElement.dataset.sideways).toBeUndefined()
    size(844, 390)
    expect(shown()).toBe('small sideways')
    expect(document.documentElement.dataset.sideways).toBe('')
  })
  it('stays as it is while the on-screen keyboard takes height from a field being typed in', async () => {
    size(820, 1180)
    render(<ArrangementProvider><Show /></ArrangementProvider>)
    act(() => screen.getByLabelText('field').focus())
    size(820, 450)
    expect(shown()).toBe('medium upright')
    await act(async () => { screen.getByLabelText('field').blur() })
    expect(shown()).toBe('small sideways')
  })
  it('stays while going from one field to the next with the keyboard open', async () => {
    size(820, 1180)
    render(<ArrangementProvider><Show /></ArrangementProvider>)
    act(() => screen.getByLabelText('field').focus())
    size(820, 450)
    // As browsers do it: what waits on the first field's going runs before the next one has the focus.
    const next = screen.getByLabelText('next field')
    await act(async () => {
      Object.defineProperty(document, 'activeElement', { value: document.body, configurable: true })
      screen.getByLabelText('field').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: next }))
      await Promise.resolve()
      Reflect.deleteProperty(document, 'activeElement')
      next.focus()
    })
    expect(shown()).toBe('medium upright')
  })
  it('goes by the layout, not by the wider window a phone reports while something sticks out of the page', () => {
    size(1180, 820)
    const root = document.documentElement
    Object.defineProperty(root, 'clientWidth', { value: 1180, configurable: true })
    Object.defineProperty(root, 'clientHeight', { value: 820, configurable: true })
    try {
      render(<ArrangementProvider><Show /></ArrangementProvider>)
      size(1230, 855)
      expect(shown()).toBe('medium sideways')
    } finally { Reflect.deleteProperty(root, 'clientWidth'); Reflect.deleteProperty(root, 'clientHeight') }
  })
  it('follows a turn of the device while typing', () => {
    size(820, 1180)
    render(<ArrangementProvider><Show /></ArrangementProvider>)
    act(() => screen.getByLabelText('field').focus())
    size(1180, 820)
    expect(shown()).toBe('medium sideways')
  })
})
