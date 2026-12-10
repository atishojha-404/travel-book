// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Modal } from '../../src/ui/kit'

afterEach(() => cleanup())

function open(onClose = vi.fn()) {
  render(
    <Modal label="Test dialog" onClose={onClose}>
      <button type="button">First</button>
      <input aria-label="Disabled" disabled />
      <input type="range" aria-label="Zoom" />
      <button type="button">Last</button>
    </Modal>,
  )
  const dialog = screen.getByRole('dialog', { name: 'Test dialog' })
  return { onClose, dialog, backdrop: dialog.parentElement! }
}

describe('Modal', () => {
  it('moves focus into the box on open', () => {
    const { dialog } = open()
    expect(document.activeElement).toBe(dialog)
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.tabIndex).toBe(-1)
  })

  it('wraps Tab from the last focusable to the first, and Shift+Tab from the first to the last', () => {
    open()
    const first = screen.getByRole('button', { name: 'First' }), last = screen.getByRole('button', { name: 'Last' })
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('Tab and Shift+Tab from the box itself go to the first and last focusables', () => {
    const { dialog } = open()
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }))
    dialog.focus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }))
  })

  it('Escape calls onClose', () => {
    const { onClose, dialog } = open()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('returns focus to returnFocusTo on unmount', () => {
    function Host() {
      const opener = useRef<HTMLButtonElement>(null)
      const [shown, setShown] = useState(false)
      return (
        <>
          <button type="button" ref={opener} onClick={() => setShown(true)}>Open</button>
          {shown && <Modal label="Child" onClose={() => setShown(false)} returnFocusTo={opener}><button type="button">Close</button></Modal>}
        </>
      )
    }
    render(<Host />)
    const opener = screen.getByRole('button', { name: 'Open' })
    fireEvent.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Child' })
    expect(document.activeElement).toBe(dialog)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('closes on a click that started on the backdrop', () => {
    const { onClose, backdrop } = open()
    fireEvent.pointerDown(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not close when the pointer went down inside the dialog and the click lands on the backdrop', () => {
    const { onClose, backdrop } = open()
    fireEvent.pointerDown(screen.getByRole('slider', { name: 'Zoom' }))
    fireEvent.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('does not throw or move focus when returnFocusTo is no longer connected', () => {
    const gone = document.createElement('button')
    document.body.appendChild(gone)
    const other = document.createElement('button')
    document.body.appendChild(other)
    const { unmount } = render(<Modal label="X" onClose={() => {}} returnFocusTo={gone}><button type="button">In</button></Modal>)
    gone.remove()
    other.focus()
    expect(() => unmount()).not.toThrow()
    expect(document.activeElement).not.toBe(gone)
    other.remove()
  })

  it('Escape does not reach a bubble-phase keydown listener on window', () => {
    const { dialog } = open()
    const seen = vi.fn()
    window.addEventListener('keydown', seen)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    window.removeEventListener('keydown', seen)
    expect(seen).not.toHaveBeenCalled()
  })

  it('ignores Escape while an IME composition is in progress', () => {
    const { onClose, dialog } = open()
    fireEvent.keyDown(dialog, { key: 'Escape', isComposing: true })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('with nested modals, Escape closes only the top one', () => {
    const outer = vi.fn(), inner = vi.fn()
    // The inner one opens later, from inside the outer one, as a real nested dialog does.
    function Host() {
      const [more, setMore] = useState(false)
      return (
        <Modal label="Outer" onClose={outer}>
          <button type="button" onClick={() => setMore(true)}>More</button>
          {more && <Modal label="Inner" onClose={inner}><button type="button">Deep</button></Modal>}
        </Modal>
      )
    }
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Deep' }), { key: 'Escape' })
    expect(inner).toHaveBeenCalledTimes(1)
    expect(outer).not.toHaveBeenCalled()
  })

  it('leaves Escape to another modal dialog that holds focus above it', () => {
    const onClose = vi.fn()
    render(
      <>
        <Modal label="Picker" onClose={onClose}><button type="button">Inside</button></Modal>
        <div role="alertdialog" aria-modal="true" aria-label="Confirm"><button type="button">Keep</button></div>
      </>,
    )
    const keep = screen.getByRole('button', { name: 'Keep' })
    keep.focus()
    fireEvent.keyDown(keep, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })
})
