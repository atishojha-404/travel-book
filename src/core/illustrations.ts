// The six bundled cover illustrations (public/illustrations/<id>.svg) and where one sits on a page.
// Both renderers place it the same way: the on-screen <img> with object-fit contain anchored to the
// bottom of the lower two thirds, and the PDF through illustrationBox.
import type { IllustrationId } from './model'

export const ILLUSTRATIONS: readonly IllustrationId[] = ['mountains', 'beach', 'city', 'forest', 'desert', 'snow']

export const ILLUSTRATION_LABEL: Record<IllustrationId, string> = {
  mountains: 'Mountains',
  beach: 'Beach',
  city: 'City',
  forest: 'Forest',
  desert: 'Desert',
  snow: 'Snow',
}

/** The illustration may be at most this fraction of the trim height tall. */
export const ILLUSTRATION_MAX_FRACTION = 2 / 3

/**
 * Where an illustration of aspect `aspect` (width / height) goes on a trim of `trim` (mm, trim coordinates):
 * the full trim width, bottom-aligned to the trim's bottom edge; if that is taller than two thirds of the
 * trim, it is scaled down to two thirds and centred horizontally.
 */
export function illustrationBox(trim: { w: number; h: number }, aspect: number): { x: number; y: number; w: number; h: number } {
  let w = trim.w
  let h = w / aspect
  const max = trim.h * ILLUSTRATION_MAX_FRACTION
  if (h > max) { h = max; w = h * aspect }
  return { x: (trim.w - w) / 2, y: trim.h - h, w, h }
}
