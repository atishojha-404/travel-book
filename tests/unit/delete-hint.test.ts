// What the editor says of a page that can't be deleted.
import { expect, it } from 'vitest'
import { SERVES } from '../../src/core/pageOrder'
import type { Page, PageKind } from '../../src/core/model'
import { deleteHint, type EditorView } from '../../src/ui/Editor/actions'

const hint = (kind: PageKind, fixed = true) => deleteHint({ fixed, targetNo: 6, target: { id: 'p', kind, background: 'lined', elements: [] } as Page } as EditorView)

it('gives the true reason for each kind of page', () => {
  expect(hint('content', false)).toContain('Delete page 6')
  expect(hint('cover')).toContain('stay in the book')
  expect(hint('notes')).toContain('multiple of 4')
  // The only other page that stays is a blank one before a panorama, whoever made it.
  expect(hint('content')).toBe(SERVES)
})
