// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResumePrompt } from '../../src/ui/ResumePrompt'

afterEach(() => cleanup())

function setup() {
  const onContinue = vi.fn(), onStartFresh = vi.fn()
  render(<ResumePrompt tripName="Goa" savedAt="2024-11-05T10:00:00Z" onContinue={onContinue} onStartFresh={onStartFresh} />)
  return { onContinue, onStartFresh }
}

describe('ResumePrompt', () => {
  it('shows an error and keeps the choices when discarding the saved book failed', () => {
    render(<ResumePrompt tripName="Goa" savedAt="2024-11-05T10:00:00Z" error="Could not discard the saved book: boom" onContinue={() => {}} onStartFresh={() => {}} />)
    expect(screen.getByRole('alert').textContent).toContain('boom')
    expect(screen.getByRole('button', { name: 'Continue where you left off' })).toBeTruthy()
  })

  it('continue is the default (focused) choice', () => {
    const { onContinue } = setup()
    const b = screen.getByRole('button', { name: 'Continue where you left off' })
    expect(document.activeElement).toBe(b)
    fireEvent.click(b)
    expect(onContinue).toHaveBeenCalled()
  })

  it('start fresh asks first; cancel keeps the saved book', () => {
    const { onStartFresh } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Start fresh' }))
    expect(screen.getByRole('alertdialog').textContent).toMatch(/discards the saved book/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onStartFresh).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('start fresh only happens after confirming', () => {
    const { onStartFresh } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Start fresh' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard and start fresh' }))
    expect(onStartFresh).toHaveBeenCalledTimes(1)
  })

  it('says where the book comes from: the folder file, or unsaved changes newer than it', () => {
    const { unmount } = render(<ResumePrompt tripName="Goa" source="file" savedAt="2024-11-05T10:00:00Z" onContinue={() => {}} onStartFresh={() => {}} />)
    expect(screen.getByText(/saved book for this trip \(travelbook\.json\)/)).toBeTruthy()
    unmount()
    render(<ResumePrompt tripName="Goa" source="autosave" savedAt="2024-11-05T11:00:00Z"
      alternate={{ source: 'file', savedAt: '2024-11-05T10:00:00Z', onChoose: () => {} }} onContinue={() => {}} onStartFresh={() => {}} />)
    expect(screen.getByText(/newer than travelbook\.json/)).toBeTruthy()
  })

  it('offers the other copy as a second choice', () => {
    const onChoose = vi.fn()
    render(<ResumePrompt tripName="Goa" source="autosave" savedAt="2024-11-05T11:00:00Z"
      alternate={{ source: 'file', savedAt: '2024-11-05T10:00:00Z', onChoose }} onContinue={() => {}} onStartFresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Open travelbook\.json from .* instead/ }))
    expect(onChoose).toHaveBeenCalled()
  })

  it('explains an unreadable project file and offers only a new book when nothing else exists', () => {
    const onStartFresh = vi.fn()
    render(<ResumePrompt tripName="Goa" problem="This file is not valid JSON." onStartFresh={onStartFresh} />)
    expect(screen.getByRole('alert').textContent).toMatch(/travelbook\.json.*not valid JSON/)
    expect(screen.queryByRole('button', { name: 'Continue where you left off' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Start a new book' }))
    expect(screen.queryByRole('alertdialog')).toBeNull() // nothing is discarded
    expect(onStartFresh).toHaveBeenCalled()
  })
})
