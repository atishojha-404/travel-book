// The More prompts dialog: every prompt for the day, one button each.
import { useId, type RefObject } from 'react'
import { Button, Modal } from '../kit'

interface Props {
  prompts: string[]
  onChoose(prompt: string): void
  onCancel(): void
  returnFocusTo?: RefObject<HTMLElement | null>
}

export function PromptDialog({ prompts, onChoose, onCancel, returnFocusTo }: Props) {
  const title = useId()
  return (
    <Modal label="More prompts" labelledBy={title} onClose={onCancel} returnFocusTo={returnFocusTo}>
      <h2 id={title}>More prompts</h2>
      <div className="tb-prompts">
        {prompts.map((p) => <Button key={p} type="button" variant="ghost" onClick={() => onChoose(p)}>{p}</Button>)}
      </div>
      <div className="tb-dialog-actions">
        <Button type="button" onClick={onCancel}>Cancel</Button>
      </div>
    </Modal>
  )
}
