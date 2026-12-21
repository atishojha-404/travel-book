// @vitest-environment happy-dom
// The editor's Add text, Add stamp and Add QR code write in the book's language and record what they wrote; a QR
// caption is recorded only when it is inserted as the form pre-filled it.
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LangId } from '../../src/core/lang'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(cleanup)

const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
const pg = (id: string): Page => ({ id, kind: 'content', background: 'lined', elements: [] })

function setup(lang: LangId) {
  const book: Book = { ...newBook('Annapurna', 'Atish'), ...(lang !== 'en' ? { lang: lang as Exclude<LangId, 'en'> } : {}), pages: [pg('p1'), pg('p2'), pg('p3'), pg('p4')] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} />
    </BookProvider>,
  )
  const added = (): Element[] => api.book.pages[0].elements
  const openQr = () => { fireEvent.click(r.getByRole('button', { name: 'Add QR code' })); return within(r.getByRole('dialog', { name: 'Add QR code' })) }
  return { ...r, added, openQr }
}

describe('editor actions in the book language', () => {
  it('Add text gives Liebes Tagebuch… in a German book, recorded', () => {
    const s = setup('de')
    fireEvent.click(s.getByRole('button', { name: 'Add text' }))
    expect(s.added()[0]).toMatchObject({ type: 'text', text: 'Liebes Tagebuch…', said: { key: 'newText' } })
  })

  it('Add stamp gives BESUCHT and this year, recorded', () => {
    const s = setup('de')
    fireEvent.click(s.getByRole('button', { name: 'Add stamp' }))
    const year = new Date().getFullYear().toString()
    expect(s.added()[0]).toMatchObject({ type: 'stamp', lines: ['BESUCHT', year], said: { key: 'newStamp', args: [year] } })
  })

  it('English is unchanged', () => {
    const s = setup('en')
    fireEvent.click(s.getByRole('button', { name: 'Add text' }))
    fireEvent.click(s.getByRole('button', { name: 'Add stamp' }))
    expect(s.added()[0]).toMatchObject({ text: 'Dear diary…' })
    expect(s.added()[1]).toMatchObject({ lines: ['VISITED', new Date().getFullYear().toString()] })
  })

  it('the QR caption is pre-filled in German and recorded when unchanged', () => {
    const s = setup('de')
    const form = s.openQr()
    const caption = form.getByRole('textbox', { name: 'Caption' }) as HTMLInputElement
    expect(caption.value).toBe('Zum Ansehen scannen')
    fireEvent.change(form.getByRole('textbox', { name: 'Link' }), { target: { value: 'https://youtu.be/x' } })
    fireEvent.click(form.getByRole('button', { name: 'Add' }))
    expect(s.added()[0]).toMatchObject({ type: 'qr', caption: 'Zum Ansehen scannen', captionSaid: { key: 'qrCaption' } })
  })

  it('an edited QR caption is not recorded', () => {
    const s = setup('de')
    const form = s.openQr()
    fireEvent.change(form.getByRole('textbox', { name: 'Caption' }), { target: { value: 'Unser Video' } })
    fireEvent.change(form.getByRole('textbox', { name: 'Link' }), { target: { value: 'https://youtu.be/x' } })
    fireEvent.click(form.getByRole('button', { name: 'Add' }))
    const qr = s.added()[0]
    expect(qr).toMatchObject({ type: 'qr', caption: 'Unser Video' })
    expect('captionSaid' in qr).toBe(false)
  })
})
