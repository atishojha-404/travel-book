// The header's menus on phones and tablets: the steps (phones only) and the buttons seldom used.
import { Ellipsis } from 'lucide-react'
import type { RefObject } from 'react'
import { MenuButton, type MenuItem } from './Editor/MenuButton'
import type { StepperProps } from './kit'

export function StepMenu<Id extends string>({ steps, current, onSelect }: StepperProps<Id>) {
  const at = steps.findIndex((s) => s.id === current)
  const label = steps[at]?.label ?? ''
  return (
    <MenuButton<Id> label={label} ariaLabel={`Step: ${label}`} icon={<span className="tb-step__num tb-step__num--on">{at + 1}</span>} onChoose={onSelect}
      items={steps.map((s) => ({ key: s.id, label: s.label, current: s.id === current, disabled: s.disabled ? 'Build the book first' : null }))} />
  )
}

export type MoreChoice = 'versions' | 'folder' | 'start' | 'credits'

interface MoreProps {
  folderName?: string
  /** How the book stands to its saved copy. */
  status: string | null
  /** Whether there are earlier versions to go to. */
  versions: boolean
  /** The way out of this trip: another folder, or the trips on this device. */
  leaving: string
  /** Whether there is a way to the start screen beside it. */
  start?: boolean
  onChoose(key: MoreChoice): void
  buttonRef: RefObject<HTMLButtonElement | null>
}

export function MoreMenu({ folderName, status, versions, leaving, start, onChoose, buttonRef }: MoreProps) {
  const items: MenuItem<MoreChoice>[] = [
    ...(versions ? [{ key: 'versions' as const, label: 'Versions' }] : []),
    { key: 'folder', label: leaving },
    ...(start ? [{ key: 'start' as const, label: 'Start screen' }] : []),
    { key: 'credits', label: 'Credits & licences' },
  ]
  return (
    <MenuButton<MoreChoice> label="More options" hideLabel alignEnd icon={<Ellipsis />} buttonRef={buttonRef} items={items} onChoose={onChoose}
      head={(folderName || status) && <>{folderName && <strong>{folderName}</strong>}{status && <div>{status}</div>}</>} />
  )
}
