export interface Step<Id extends string = string> { id: Id; label: string; disabled?: boolean }

export interface StepperProps<Id extends string = string> { steps: Step<Id>[]; current: Id; onSelect(id: Id): void }

/** The Pick / Crew / Edit / Export steps. Each button's accessible name is exactly its label (the number is aria-hidden). */
export function Stepper<Id extends string = string>({ steps, current, onSelect }: StepperProps<Id>) {
  return (
    <ol className="tb-stepper">
      {steps.map((s, i) => (
        <li key={s.id}>
          <button
            type="button"
            className="tb-step"
            aria-current={s.id === current ? 'step' : undefined}
            disabled={s.disabled}
            onClick={() => onSelect(s.id)}
          >
            <span className="tb-step__num" aria-hidden="true">{i + 1}</span>
            {s.label}
          </button>
        </li>
      ))}
    </ol>
  )
}
