// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Callout, IconButton, ProgressBar, Stepper } from '../../src/ui/kit'

afterEach(() => cleanup())

describe('UI kit', () => {
  it('IconButton keeps a caller-supplied title and defaults it to the label', () => {
    render(<><IconButton label="Undo" title="Undo (Ctrl/Cmd+Z)" icon={<svg />} /><IconButton label="Redo" icon={<svg />} /></>)
    expect(screen.getByRole('button', { name: 'Undo' }).getAttribute('title')).toBe('Undo (Ctrl/Cmd+Z)')
    expect(screen.getByRole('button', { name: 'Redo' }).getAttribute('title')).toBe('Redo')
  })

  it('IconButton exposes its label as name and tooltip', () => {
    render(<IconButton label="Undo" icon={<svg />} onClick={() => {}} />)
    const b = screen.getByRole('button', { name: 'Undo' })
    expect(b.getAttribute('title')).toBe('Undo')
    expect(b.getAttribute('type')).toBe('button')
  })

  it('ProgressBar determinate', () => {
    render(<ProgressBar value={42.4} label="Opening" valueText="42 percent" />)
    const bar = screen.getByRole('progressbar', { name: 'Opening' })
    expect(bar.getAttribute('aria-valuenow')).toBe('42')
    expect(bar.getAttribute('aria-valuemin')).toBe('0')
    expect(bar.getAttribute('aria-valuemax')).toBe('100')
    expect(bar.getAttribute('aria-valuetext')).toBe('42 percent')
  })

  it('ProgressBar indeterminate', () => {
    render(<ProgressBar value={null} label="Opening" />)
    const bar = screen.getByRole('progressbar', { name: 'Opening' })
    expect(bar.hasAttribute('aria-valuenow')).toBe(false)
  })

  it('ProgressBar clamps to 0..100 and treats NaN as indeterminate', () => {
    const { rerender } = render(<ProgressBar value={150} label="P" />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')
    expect((screen.getByRole('progressbar').firstChild as HTMLElement).style.width).toBe('100%')
    rerender(<ProgressBar value={-20} label="P" />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0')
    rerender(<ProgressBar value={Number.NaN} label="P" />)
    expect(screen.getByRole('progressbar').hasAttribute('aria-valuenow')).toBe(false)
    expect(screen.getByRole('progressbar').className).toContain('tb-progress--indeterminate')
  })

  it('Stepper marks the current step and disables steps', () => {
    const onSelect = vi.fn()
    render(
      <Stepper
        steps={[{ id: 'pick', label: 'Pick' }, { id: 'crew', label: 'Crew' }, { id: 'edit', label: 'Edit', disabled: true }]}
        current="crew"
        onSelect={onSelect}
      />,
    )
    expect(screen.getByRole('button', { name: 'Crew' }).getAttribute('aria-current')).toBe('step')
    expect(screen.getByRole('button', { name: 'Pick' }).hasAttribute('aria-current')).toBe(false)
    expect((screen.getByRole('button', { name: 'Edit' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }))
    expect(onSelect).toHaveBeenCalledWith('pick')
  })

  it('Callout error is an alert', () => {
    render(<Callout tone="error">Could not save</Callout>)
    expect(screen.getByRole('alert').textContent).toContain('Could not save')
  })

  it('Callout info and warning have no role unless one is passed', () => {
    const { container } = render(<><Callout tone="info">Fyi</Callout><Callout tone="warning">Careful</Callout></>)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(container.querySelectorAll('[role]')).toHaveLength(0)
    cleanup()
    render(<Callout tone="warning" role="status">Careful</Callout>)
    expect(screen.getByRole('status').textContent).toContain('Careful')
    cleanup()
    render(<Callout tone="error" role="note">Quiet</Callout>)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
