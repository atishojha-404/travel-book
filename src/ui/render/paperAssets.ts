import type { IllustrationId } from '../../core/model'
// Where the bundled paper textures (made by scripts/make-papers.ts) are served from.
export const paperUrl = (name: 'watercolour' | 'map'): string => `${import.meta.env.BASE_URL}papers/${name}.jpg`

// Where the bundled cover illustrations are served from.
export const illustrationUrl = (id: IllustrationId): string => `${import.meta.env.BASE_URL}illustrations/${id}.svg`
