import { useState } from 'react'

export interface RelinkInfo { relinked: { from: string; to: string }[]; missing: string[]; ambiguous?: string[]; changed?: string[]; skipped?: string[] }

/** Banner after opening a saved book whose photos moved or went missing; dismissible. */
export function RelinkSummary({ info }: { info: RelinkInfo }) {
  const [open, setOpen] = useState(true)
  const ambiguous = info.ambiguous ?? [], changed = info.changed ?? [], skipped = info.skipped ?? []
  if (!open || (!info.relinked.length && !info.missing.length && !ambiguous.length && !changed.length && !skipped.length)) return null
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
  return (
    <div data-testid="relink-summary" role="status" style={{ padding: '6px 12px', background: '#fff4d6', color: '#3a2e00', fontSize: 14, borderBottom: '1px solid #e0c97a' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
        <span>
          {info.relinked.length > 0 && <>{n(info.relinked.length, 'renamed or moved photo')} found again automatically. </>}
          {ambiguous.length > 0 && <>{n(ambiguous.length, 'photo')} could not be matched safely because several files look the same; they show as missing. </>}
          {changed.length > 0 && <>{n(changed.length, 'photo')} {changed.length === 1 ? 'has' : 'have'} a different file size than when the book was saved (edited or replaced?). </>}
          {skipped.length > 0 && <>{n(skipped.length, 'damaged element')} in travelbook.json could not be read and {skipped.length === 1 ? 'was' : 'were'} left out ({skipped.slice(0, 5).join('; ')}{skipped.length > 5 ? '…' : ''}). </>}
          {info.missing.length > 0 && <>{n(info.missing.length, 'photo')} still missing from this folder; they show as a grey “Photo missing” box and are listed when you export.</>}
        </span>
        <button type="button" onClick={() => setOpen(false)} style={{ marginLeft: 'auto', fontSize: 13 }}>Dismiss</button>
      </div>
      {info.relinked.length > 0 && (
        <details><summary>Found again ({info.relinked.length})</summary>
          <ul style={{ margin: '2px 0' }}>{info.relinked.map((r) => <li key={r.from} data-testid="relinked">{r.from} → {r.to}</li>)}</ul>
        </details>
      )}
      {ambiguous.length > 0 && (
        <details><summary>Could not match ({ambiguous.length})</summary>
          <ul style={{ margin: '2px 0' }}>{ambiguous.map((m) => <li key={m} data-testid="relink-ambiguous">{m}</li>)}</ul>
        </details>
      )}
      {changed.length > 0 && (
        <details><summary>Changed ({changed.length})</summary>
          <ul style={{ margin: '2px 0' }}>{changed.map((m) => <li key={m} data-testid="relink-changed">{m}</li>)}</ul>
        </details>
      )}
      {info.missing.length > 0 && (
        <details open={info.missing.length <= 8}><summary>Still missing ({info.missing.length})</summary>
          <ul style={{ margin: '2px 0' }}>{info.missing.map((m) => <li key={m} data-testid="relink-missing">{m}</li>)}</ul>
        </details>
      )}
    </div>
  )
}
