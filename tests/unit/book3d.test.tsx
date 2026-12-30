// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { Book3D, type BookHandle } from '../../src/ui/landing/Book3D'

afterEach(cleanup)
const faces = Array.from({ length: 12 }, (_, i) => <button key={i}>face {i}</button>)
const turns = () => Array.from(document.querySelectorAll<HTMLElement>('.tb-book3d__leaf')).map((l) => l.style.getPropertyValue('--turn'))

describe('Book3D', () => {
  it('is one picture with a description, and nothing in it can be reached', () => {
    render(<Book3D at={0} faces={faces} label="A travel book" />)
    const img = screen.getByRole('img', { name: 'A travel book' })
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(img.querySelector('[inert][aria-hidden="true"]')?.querySelectorAll('.tb-book3d__face').length).toBe(12)
  })
  it('turns without being drawn anew', () => {
    const book = createRef<BookHandle>()
    let drawn = 0
    const Count = () => { drawn++; return null }
    render(<Book3D ref={book} at={0} faces={[<Count key="c" />, ...faces.slice(1)]} label="A travel book" />)
    book.current!.set(2)
    expect(turns()).toEqual(['-180deg', '-180deg', '0deg', '0deg', '0deg', '0deg'])
    expect(screen.getByRole('img').dataset.at).toBe('2')
    expect(drawn).toBe(1)
  })
})
