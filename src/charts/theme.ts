/*
 * Shared values for the hand-drawn SVG figures. Every paint value is an SVG
 * attribute, not a CSS class, so a figure exported as SVG looks the same
 * outside the page.
 */

export const FONT = "'Geist Variable', Geist, 'Helvetica Neue', Helvetica, Arial, sans-serif"

export const INK = '#221f1b'
export const INK_2 = '#5a5146'
export const MUTED = '#746959'
export const GRID = '#e9e0cd'
export const AXIS = '#c9bca4'
export const SURFACE = '#fbf7ee'

/** Series colours, validated for colour-vision deficiency on the paper surface (#fbf7ee) */
export const C = {
  econ: '#1f63a3',
  social: '#b0761f',
  selected: '#1f63a3',
  peerA: '#b0761f',
  peerB: '#8a4a88',
  other: '#c9bfae',
  avg: '#5a5146',
  outside: '#e9e0cd',
  /** Row or node highlight: the accent-soft wash */
  highlight: '#e4e9e8',
}

export const linear =
  (d0: number, d1: number, r0: number, r1: number) =>
  (v: number): number =>
    r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0)

/** Round tick values covering [lo, hi] */
export function niceTicks(lo: number, hi: number, target = 5) {
  const raw = (hi - lo) / Math.max(1, target)
  const mag = 10 ** Math.floor(Math.log10(raw || 1))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? mag * 10
  const ticks: number[] = []
  for (let t = Math.ceil(lo / step - 1e-9) * step; t <= hi + 1e-9; t += step) ticks.push(+t.toFixed(6))
  let decimals = 0
  while (decimals < 4 && Math.abs(Math.round(step * 10 ** decimals) - step * 10 ** decimals) > 1e-6) decimals++
  return { ticks, step, fmt: (v: number) => v.toFixed(decimals) }
}

/** Domain padded and snapped to `step`, kept within 0–1 */
export function scoreDomain(values: number[], step = 0.05, pad = 0.015): [number, number] {
  const lo = Math.max(0, Math.floor((Math.min(...values) - pad) / step) * step)
  const hi = Math.min(1, Math.ceil((Math.max(...values) + pad) / step) * step)
  return [+lo.toFixed(4), +hi.toFixed(4)]
}

let ctx: CanvasRenderingContext2D | null = null
/** Rendered width of a label, so labels can be placed without guessing */
export function textWidth(s: string, size = 11, weight = 400) {
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return s.length * size * 0.56
  ctx.font = `${weight} ${size}px ${FONT}`
  return ctx.measureText(s).width
}

/** Shorten a label with an ellipsis until it fits */
export function fitText(s: string, max: number, size = 11, weight = 400) {
  if (textWidth(s, size, weight) <= max) return s
  let t = s
  while (t.length > 1 && textWidth(`${t}…`, size, weight) > max) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

/** Base text props for SVG labels */
export const txt = (size = 11, fill = INK_2, weight = 400) => ({
  fontFamily: FONT,
  fontSize: size,
  fill,
  fontWeight: weight,
  style: { fontVariantNumeric: 'tabular-nums' } as const,
})

export type Swatch = 'line' | 'dashed' | 'dotted' | 'dot' | 'ring' | 'square' | 'triangle' | 'diamond' | 'tick'
export interface LegendEntry {
  label: string
  color: string
  kind: Swatch
}

export const LEGEND_GAP = 18
export const legendWidth = (items: LegendEntry[]) =>
  items.reduce((s, it) => s + 22 + textWidth(it.label, 11.5), 0) + LEGEND_GAP * (items.length - 1)

