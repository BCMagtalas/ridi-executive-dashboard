/*
 * Shared values for the hand-drawn SVG figures. Every paint value is an SVG
 * attribute, not a CSS class, so a figure exported as SVG looks the same
 * outside the page.
 */

import type { SectorKey } from '../lib/data'

export const FONT = "'Geist Variable', Geist, 'Helvetica Neue', Helvetica, Arial, sans-serif"

export const INK = '#15171b'
export const INK_2 = '#4b5059'
export const MUTED = '#6b717b'
export const GRID = '#eceef2'
export const AXIS = '#c8cdd4'
export const SURFACE = '#ffffff'

/** Series colours, validated for colour-vision deficiency on white */
export const C = {
  econ: '#1d5bc6',
  social: '#b8860b',
  selected: '#1d5bc6',
  peerA: '#b8860b',
  peerB: '#8a4a88',
  other: '#c3c8d0',
  avg: '#4b5059',
  outside: '#eceef2',
  /** Row or node highlight: the accent-soft wash */
  highlight: '#e8eefa',
}

/**
 * One colour per sector, used the same way in every chart. The reference categorical hues
 * (dataviz skill), ordered so neighbouring sectors pass the colour-vision checks; yellow,
 * orange and aqua sit under 3:1 on white, so sector marks always carry their name.
 */
export const SECTOR_COLOR: Record<SectorKey, string> = {
  ENR: '#f2a600',
  WTR: '#257de0',
  ICT: '#00b894',
  TRN: '#f47230',
  EDU: '#6a4ce2',
  HLT: '#ec4647',
  SWM: '#008a17',
}

/** Island groups: flag blue and gold, with a sea green for Mindanao (red stays reserved for shortfalls) */
export const ISLAND_COLOR: Record<string, string> = {
  Luzon: '#1d5bc6',
  Visayas: '#b8860b',
  Mindanao: '#0b8f74',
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

