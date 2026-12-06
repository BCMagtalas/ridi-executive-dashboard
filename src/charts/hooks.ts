import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/** Size of an element, kept current with a ResizeObserver */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // Measure before first paint; the observer then keeps it current
    const r0 = el.getBoundingClientRect()
    setSize({ w: Math.floor(r0.width), h: Math.floor(r0.height) })
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

export interface Tip {
  x: number
  y: number
  content: ReactNode
}

/** Tooltip state for a plot; `show` takes a pointer event and the content */
export function useTip() {
  const [tip, setTip] = useState<Tip | null>(null)
  const show = (e: React.PointerEvent | React.MouseEvent, content: ReactNode) => {
    const host = (e.currentTarget as Element).closest('[data-plot-host]')
    const r = host?.getBoundingClientRect()
    if (r) setTip({ x: e.clientX - r.left, y: e.clientY - r.top, content })
  }
  return { tip, show, hide: () => setTip(null) }
}

