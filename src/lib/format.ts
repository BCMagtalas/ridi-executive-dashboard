/** Scores are 0–1 and always shown to three decimals */
export const fmt = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? '—' : v.toFixed(3))

/** Signed change, with a true minus sign */
export const signed = (v: number | null | undefined) => {
  if (v == null || Number.isNaN(v)) return '—'
  const s = Math.abs(v).toFixed(3)
  if (s === '0.000') return '0.000'
  return `${v > 0 ? '+' : '−'}${s}`
}

export const pct = (v: number) => Math.round(v * 100).toString()

export const ordinal = (n: number) => `#${n}`

/** Lower-case a name for use mid-sentence, keeping acronyms such as ICT */
export const lc = (s: string) => (/^[A-Z]{2,}$/.test(s) ? s : s.toLowerCase())
