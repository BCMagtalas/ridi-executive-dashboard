/** Five-class sequential ramp, yellow-green to deep blue, light to dark */
export const RAMP = ['#e3f4b8', '#a1dab4', '#41b6c4', '#2c7fb8', '#253494']
export const classOf = (v: number, lo: number, hi: number) => {
  const t = hi === lo ? 0.5 : (v - lo) / (hi - lo)
  return Math.min(4, Math.floor(t * 5))
}
