// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { overallPercent, type OpenProgress } from '../../src/core/progress'
import { OpeningView } from '../../src/ui/OpeningView'
import { ProgressPill } from '../../src/ui/ProgressPill'

afterEach(() => cleanup())

const p = (o: Partial<OpenProgress>): OpenProgress => ({ phase: 'reading', done: 0, total: 0, phaseStartedAt: 0, failures: 0, ...o })

describe('OpeningView', () => {
  it('shows phase, count and time left', () => {
    const progress = p({ phase: 'reading', done: 40, total: 100, phaseStartedAt: 0 })
    const { container } = render(<OpeningView folderName="Goa" progress={progress} now={40_000} failures={null} />)
    const text = container.textContent ?? ''
    expect(text).toContain('Reading dates and cameras')
    expect(text).toContain('40 / 100')
    expect(text).toContain('about 1 min left')
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(String(Math.round(overallPercent(progress)!)))
  })

  it('announces the phase title politely, once per phase', () => {
    render(<OpeningView folderName="Goa" progress={p({ phase: 'reading', done: 1, total: 10 })} now={1000} failures={null} />)
    const live = screen.getByRole('heading', { name: 'Reading dates and cameras' })
    expect(live.getAttribute('aria-live')).toBe('polite')
    expect(screen.getAllByRole('heading').filter((h) => h.hasAttribute('aria-live'))).toHaveLength(1)
  })

  it('comparing is a part of reading, with a count of its own', () => {
    const { container } = render(<OpeningView folderName="Goa" progress={p({ phase: 'comparing', done: 512, total: 2000 })} now={1000} failures={null} />)
    expect(container.querySelector('[aria-current="step"]')!.textContent).toContain('Reading dates and cameras')
    expect(screen.getByRole('heading', { name: 'Looking for photos that came twice' })).toBeTruthy()
    expect(container.querySelector('.tb-opening__count')!.textContent).toBe('512 / 2,000')
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('5%, looking for photos that came twice: 512 / 2,000')
  })
  it('listing is indeterminate', () => {
    const { container } = render(<OpeningView folderName="Goa" progress={p({ phase: 'listing', done: 12, total: null })} now={1000} failures={null} />)
    expect(screen.getByRole('progressbar').hasAttribute('aria-valuenow')).toBe(false)
    expect(container.textContent).toContain('12 found')
  })

  it('lists failures in an expandable section', () => {
    render(<OpeningView folderName="Goa" progress={p({ failures: 2, done: 3, total: 10 })} now={1000}
      failures={<ul><li data-testid="thumb-error">a.jpg: bad</li><li data-testid="thumb-error">b.jpg: bad</li></ul>} />)
    expect(screen.getAllByTestId('thumb-error')).toHaveLength(2)
    expect(screen.getAllByTestId('thumb-error')[0].closest('details')).toBeTruthy()
  })
})

describe('ProgressPill', () => {
  it('shows thumbnails count', () => {
    const { container } = render(<ProgressPill progress={p({ phase: 'thumbnails', done: 512, total: 1021 })} />)
    expect(container.textContent).toContain('512 / 1,021')
    expect(screen.getByRole('progressbar')).toBeTruthy()
  })
})
