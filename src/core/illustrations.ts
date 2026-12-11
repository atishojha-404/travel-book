// The six bundled cover illustrations (public/illustrations/<id>.svg) and where one sits on a page.
// Both renderers place it the same way: the on-screen <img> with object-fit contain anchored to the
// bottom of a bleed-box-wide box two thirds of the trim tall, and the PDF through illustrationBox.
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
 * Where an illustration of aspect `aspect` (width / height) goes (mm, trim coordinates, so the bleed box
 * starts at (-bleed, -bleed)): the full bleed-box width, bottom-aligned to the bleed box's bottom edge and
 * centred; if that is taller than two thirds of the trim height, it is scaled down to exactly that height
 * (still bottom-aligned and centred). Filling the bleed means no paper strip shows under the ground if the
 * cut drifts.
 */
export function illustrationBox(trim: { w: number; h: number }, bleed: number, aspect: number): { x: number; y: number; w: number; h: number } {
  const bw = trim.w + 2 * bleed
  let w = bw
  let h = w / aspect
  const max = trim.h * ILLUSTRATION_MAX_FRACTION
  if (h > max) { h = max; w = h * aspect }
  return { x: -bleed + (bw - w) / 2, y: trim.h + bleed - h, w, h }
}
