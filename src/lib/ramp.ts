/** Five-class sequential ramp in the accent hue, light to dark */
export const RAMP = ['#e6edf6', '#bfd0e6', '#87a7cf', '#4e78b0', '#1c4f8f']
export const classOf = (v: number, lo: number, hi: number) => {
  const t = hi === lo ? 0.5 : (v - lo) / (hi - lo)
  return Math.min(4, Math.floor(t * 5))
}
