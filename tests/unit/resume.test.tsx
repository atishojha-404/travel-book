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
})
