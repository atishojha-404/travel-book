// @vitest-environment happy-dom
import { useRef, useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Drawer, Modal } from '../../src/ui/kit'

afterEach(() => cleanup())

function Host({ from = 'bottom', onClosed = () => {}, tall }: { from?: 'bottom' | 'side'; onClosed?(): void; tall?: boolean }) {
  const [open, setOpen] = useState(false), [asking, setAsking] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={opener} onClick={() => setOpen(true)}>Open</button>
      <button onClick={() => setAsking(true)}>Ask</button>
      {open && (
        <Drawer title="Stickers" from={from} tall={tall} returnFocusTo={opener} onClose={() => { setOpen(false); onClosed() }}>
          <input aria-label="inside" />
          <div data-own-escape=""><button>menu</button></div>
        </Drawer>
      )}
      {asking && <Modal label="Question" onClose={() => setAsking(false)}>?</Modal>}
    </>
  )
}
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open' }))
const drawer = () => screen.queryByRole('region', { name: 'Stickers' })
const drag = (dy: number) => {
  const grip = document.querySelector('.tb-drawer__grip')!
  fireEvent.pointerDown(grip, { pointerId: 1, clientX: 50, clientY: 400, button: 0 })
  fireEvent.pointerMove(grip, { pointerId: 1, clientX: 50, clientY: 400 + dy })
  fireEvent.pointerUp(grip, { pointerId: 1, clientX: 50, clientY: 400 + dy })
}

describe('Drawer', () => {
  it('takes the focus to its heading, and is no dialog (the app keeps its shortcuts)', () => {
    render(<Host />); open()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Stickers' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('Close and Escape close it and give the focus back', () => {
    const closed = vi.fn()
    render(<Host onClosed={closed} />); open()
    fireEvent.click(screen.getByRole('button', { name: 'Close Stickers' }))
    expect(drawer()).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }))
    open()
    fireEvent.keyDown(screen.getByLabelText('inside'), { key: 'Escape' })
    expect(closed).toHaveBeenCalledTimes(2)
    expect(drawer()).toBeNull()
  })
  it('leaves Escape to a menu inside it, and to an open dialog', () => {
    render(<Host />); open()
    fireEvent.keyDown(screen.getByRole('button', { name: 'menu' }), { key: 'Escape' })
    expect(drawer()).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(drawer()).not.toBeNull()
  })
  it('does not take the focus back from where it has gone since', () => {
    render(<Host />); open()
    const ask = screen.getByRole('button', { name: 'Ask' })
    ask.focus()
    fireEvent.click(screen.getByRole('button', { name: 'Close Stickers' }))
    expect(document.activeElement).toBe(ask)
  })
  it('gets taller and shorter by a button', () => {
    render(<Host />); open()
    expect(drawer()!.dataset.tall).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Make taller' }))
    expect(drawer()!.dataset.tall).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Make shorter' }))
    expect(drawer()!.dataset.tall).toBeUndefined()
  })
  it('can start tall', () => { render(<Host tall />); open(); expect(drawer()!.dataset.tall).toBe('') })
  it('is pulled up to be tall, and down to be short and then closed; a small move does nothing', () => {
    render(<Host />); open()
    drag(-20); expect(drawer()!.dataset.tall).toBeUndefined()
    drag(-80); expect(drawer()!.dataset.tall).toBe('')
    drag(80); expect(drawer()!.dataset.tall).toBeUndefined()
    drag(20); expect(drawer()).not.toBeNull()
    drag(80); expect(drawer()).toBeNull()
  })
  it('from the side has no grip', () => {
    render(<Host from="side" />); open()
    expect(document.querySelector('.tb-drawer__grip')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Make taller' })).toBeNull()
  })
})
