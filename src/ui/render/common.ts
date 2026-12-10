import type { CSSProperties } from 'react'
import type { Box } from '../../core/model'

/** Absolute placement of an element box (mm) at `scale` px/mm, rotated about its centre. */
export const boxStyle = (box: Box, rotation: number, scale: number): CSSProperties => ({
  position: 'absolute',
  left: box.x * scale,
  top: box.y * scale,
  width: box.w * scale,
  height: box.h * scale,
  transform: rotation ? `rotate(${rotation}deg)` : undefined,
  transformOrigin: '50% 50%',
  boxSizing: 'border-box',
})

export const fill: CSSProperties = { position: 'absolute', inset: 0 }
