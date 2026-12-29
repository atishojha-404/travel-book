import { useState } from 'react'
import { TriangleAlert, X } from 'lucide-react'
import { IconButton } from './kit'

export interface RelinkInfo { relinked: { from: string; to: string }[]; missing: string[]; ambiguous?: string[]; changed?: string[]; skipped?: string[]; /** People none of whose photos were found. */ lost?: string[] }

/** Banner after opening a saved book whose photos moved or went missing; dismissible. */
export function RelinkSummary({ info }: { info: RelinkInfo }) {
  const [open, setOpen] = useState(true)
  const ambiguous = info.ambiguous ?? [], changed = info.changed ?? [], skipped = info.skipped ?? [], lost = info.lost ?? []
  if (!open || (!info.relinked.length && !info.missing.length && !ambiguous.length && !changed.length && !skipped.length && !lost.length)) return null
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
  return (
    <div data-testid="relink-summary" role="status" className="tb-relink">
      <div className="tb-relink__head">
        <TriangleAlert className="tb-icon tb-relink__icon" aria-hidden="true" />
        <span className="tb-relink__text">
          {info.relinked.length > 0 && <>{n(info.relinked.length, 'renamed or moved photo')} found again automatically. </>}
          {ambiguous.length > 0 && <>{n(ambiguous.length, 'photo')} could not be matched safely because several files look the same; they show as missing. </>}
          {changed.length > 0 && <>{n(changed.length, 'photo')} {changed.length === 1 ? 'has' : 'have'} a different file size than when the book was saved (edited or replaced?). </>}
          {skipped.length > 0 && <>{n(skipped.length, 'damaged element')} in travelbook.json could not be read and {skipped.length === 1 ? 'was' : 'were'} left out ({skipped.slice(0, 5).join('; ')}{skipped.length > 5 ? '…' : ''}). </>}
          {lost.length > 0 && <>No photos of {lost.length > 1 ? `${lost.slice(0, -1).join(', ')} or ${lost.at(-1)}` : lost[0]} were found. </>}
          {info.missing.length > 0 && <>{n(info.missing.length, 'photo')} still missing from this folder; they show as a grey “Photo missing” box and are listed when you export.</>}
        </span>
        <IconButton label="Dismiss" icon={<X />} size="sm" onClick={() => setOpen(false)} className="tb-relink__dismiss" />
      </div>
      {info.relinked.length > 0 && (
        <details className="tb-relink__details"><summary>Found again ({info.relinked.length})</summary>
          <ul>{info.relinked.map((r) => <li key={r.from} data-testid="relinked">{r.from} → {r.to}</li>)}</ul>
        </details>
      )}
      {ambiguous.length > 0 && (
        <details className="tb-relink__details"><summary>Could not match ({ambiguous.length})</summary>
          <ul>{ambiguous.map((m) => <li key={m} data-testid="relink-ambiguous">{m}</li>)}</ul>
        </details>
      )}
      {changed.length > 0 && (
        <details className="tb-relink__details"><summary>Changed ({changed.length})</summary>
          <ul>{changed.map((m) => <li key={m} data-testid="relink-changed">{m}</li>)}</ul>
        </details>
      )}
      {info.missing.length > 0 && (
        <details className="tb-relink__details" open={info.missing.length <= 8}><summary>Still missing ({info.missing.length})</summary>
          <ul>{info.missing.map((m) => <li key={m} data-testid="relink-missing">{m}</li>)}</ul>
        </details>
      )}
    </div>
  )
}
