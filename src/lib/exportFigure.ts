import { FONT, INK, INK_2, MUTED, textWidth } from '../charts/theme'

export interface FigureMeta {
  label: string
  title: string
  subtitle?: string
  notes?: string
  source: string
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export const fileName = (m: FigureMeta) => `ridi-${slug(m.label)}-${slug(m.title)}`.slice(0, 90)

function save(href: string, name: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.click()
}

const skip = (n: Node) => !(n instanceof Element && n.hasAttribute('data-export-ignore'))

/** Whole figure (number, title, plot, notes) as a PNG at four times screen size */
export async function exportPng(node: HTMLElement, meta: FigureMeta) {
  const { toPng } = await import('html-to-image')
  // Notes and sources fold away on screen; the exported figure always prints them
  const caption = node.querySelector<HTMLDetailsElement>('details[data-caption]')
  const wasOpen = caption?.open ?? true
  if (caption) caption.open = true
  let url: string
  try {
    url = await toPng(node, {
      pixelRatio: 4,
      backgroundColor: '#ffffff',
      filter: skip,
      style: { boxShadow: 'none', borderRadius: '0' },
    })
  } finally {
    if (caption) caption.open = wasOpen
  }
  save(url, `${fileName(meta)}.png`)
}

function wrap(text: string, max: number, size: number) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (line && textWidth(next, size) > max) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Vector figure: the plot SVG with the number and title above and the notes
 * below, all as SVG text. Opens in Illustrator, Inkscape and Word.
 */
export function exportSvg(node: HTMLElement, meta: FigureMeta) {
  const plot = node.querySelector<SVGSVGElement>('svg[data-plot]')
  if (!plot) return
  const { width: pw, height: ph } = plot.getBoundingClientRect()

  const clone = plot.cloneNode(true) as SVGSVGElement
  clone.querySelectorAll('[data-export-ignore]').forEach((el) => el.remove())
  clone.setAttribute('x', '24')
  clone.setAttribute('width', String(pw))
  clone.setAttribute('height', String(ph))
  clone.removeAttribute('class')
  clone.removeAttribute('style')

  const W = Math.round(pw + 48)
  const maxText = W - 48
  const titleLines = wrap(`${meta.label}. ${meta.title}`, maxText, 14)
  const subLines = meta.subtitle ? wrap(meta.subtitle, maxText, 12) : []
  let y = 30
  const head: string[] = []
  titleLines.forEach((l) => {
    head.push(`<text x="24" y="${y}" font-family="${esc(FONT)}" font-size="14" font-weight="600" fill="${INK}">${esc(l)}</text>`)
    y += 18
  })
  subLines.forEach((l) => {
    head.push(`<text x="24" y="${y}" font-family="${esc(FONT)}" font-size="12" fill="${INK_2}">${esc(l)}</text>`)
    y += 16
  })
  y += 8
  clone.setAttribute('y', String(y))
  y += ph + 20

  const foot: string[] = []
  const noteLines = [
    ...(meta.notes ? wrap(`Note: ${meta.notes}`, maxText, 11) : []),
    ...wrap(`Source: ${meta.source}`, maxText, 11),
  ]
  noteLines.forEach((l) => {
    foot.push(`<text x="24" y="${y}" font-family="${esc(FONT)}" font-size="11" fill="${MUTED}">${esc(l)}</text>`)
    y += 15
  })
  const H = Math.round(y + 12)

  const body = new XMLSerializer().serializeToString(clone)
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="100%" height="100%" fill="#ffffff"/>
${head.join('\n')}
${body}
${foot.join('\n')}
</svg>`
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  save(url, `${fileName(meta)}.svg`)
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
