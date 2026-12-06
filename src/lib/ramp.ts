/** Five-class sequential ramp in the accent hue, light to dark */
export const RAMP = ['#e2e8ea', '#b8c9d6', '#7f9fbd', '#45739f', '#1d4f80']
export const classOf = (v: number, lo: number, hi: number) => {
  const t = hi === lo ? 0.5 : (v - lo) / (hi - lo)
  return Math.min(4, Math.floor(t * 5))
}
