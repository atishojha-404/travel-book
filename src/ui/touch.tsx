// Whether a finger or a mouse is in use, by the last press. On a laptop with a touchscreen it is now one, now the other.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export const isFinger = (e: { pointerType: string }): boolean => e.pointerType === 'touch'

/** Whether a finger is the main way to point here, whatever was used last. */
export const mainlyTouch = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

/** False without a provider: a component shown by itself is used with a mouse. */
export const TouchContext = createContext(false)
export const useTouch = (): boolean => useContext(TouchContext)

export function TouchProvider({ children }: { children: ReactNode }) {
  // Before the first press: what the device is mainly pointed at with.
  const [touch, setTouch] = useState(mainlyTouch)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (isFinger(e)) setTouch(true)
      else if (e.pointerType === 'mouse') setTouch(false) // a pen comes with either
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [])
  return <TouchContext.Provider value={touch}>{children}</TouchContext.Provider>
}
