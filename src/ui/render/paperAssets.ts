import type { IllustrationId } from '../../core/model'
import { publicUrl } from '../../platform/publicUrl'

// Where the bundled paper textures (made by scripts/make-papers.ts) are served from.
export const paperUrl = (name: 'watercolour' | 'map'): string => publicUrl(`papers/${name}.jpg`)

// Where the bundled cover illustrations are served from.
export const illustrationUrl = (id: IllustrationId): string => publicUrl(`illustrations/${id}.svg`)
