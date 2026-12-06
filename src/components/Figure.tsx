import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Download } from 'lucide-react'
import { exportPng, exportSvg, type FigureMeta } from '../lib/exportFigure'
import { cx } from '../lib/cx'

export const SOURCE = 'Synthetic RIDI regional panel, 2020–2025, built for this prototype; values do not describe actual regional conditions.'

function ExportMenu({ target, meta, vector }: { target: React.RefObject<HTMLElement | null>; meta: FigureMeta; vector: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const run = async (kind: 'png' | 'svg') => {
    setOpen(false)
    if (!target.current) return
    setBusy(true)
    try {
      if (kind === 'png') await exportPng(target.current, meta)
      else exportSvg(target.current, meta)
    } finally {
      setBusy(false)
    }
  }

  const item = 'flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left transition-colors duration-150 hover:bg-raised'
  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Download ${meta.label}`}
        title={`Download ${meta.label}`}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          'grid size-8 place-items-center rounded-lg text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink',
          busy && 'animate-pulse',
        )}
      >
        <Download size={15} strokeWidth={1.75} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute top-9 right-0 z-30 w-52 rounded-lg bg-card p-1 text-[12.5px] shadow-pop">
          <button role="menuitem" type="button" className={item} onClick={() => run('png')}>
            <span className="text-ink">PNG image</span>
            <span className="text-[11.5px] text-muted">Four times screen size, for slides and print</span>
          </button>
          {vector && (
            <button role="menuitem" type="button" className={item} onClick={() => run('svg')}>
              <span className="text-ink">SVG vector</span>
              <span className="text-[11.5px] text-muted">Editable, for journals and reports</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A numbered exhibit: number and title, the plot, then notes and source, in
 * the order a report prints them. The download menu exports the same frame.
 */
export function Figure({
  label,
  title,
  subtitle,
  controls,
  notes,
  source = SOURCE,
  children,
  className,
  bodyClassName,
  vector = true,
  fixed,
}: {
  /** "Figure 3" or "Table 1" */
  label: string
  title: string
  subtitle?: string
  controls?: ReactNode
  notes?: string
  source?: string
  children: ReactNode
  className?: string
  /** Height on narrow screens; on desktop the body fills the figure */
  bodyClassName?: string
  vector?: boolean
  /** Body keeps the height in bodyClassName on every screen instead of filling the figure */
  fixed?: boolean
}) {
  const ref = useRef<HTMLElement>(null)
  const meta: FigureMeta = { label, title, subtitle, notes, source }
  return (
    <figure ref={ref} className={cx('flex min-w-0 flex-col rounded-xl bg-card shadow-card', !fixed && 'min-h-0', className)}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-[14px] leading-5 font-[550] text-pretty tracking-[-0.005em] text-ink">
            <span className="text-ink-2">{label}.</span> {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-[12px] leading-[18px] text-pretty text-ink-2">{subtitle}</p>}
        </div>
        <div data-export-ignore className="-mr-1.5 flex flex-wrap items-center justify-end gap-2">
          {controls}
          <ExportMenu target={ref} meta={meta} vector={vector} />
        </div>
      </header>
      <div className={cx('relative mx-5 mt-3 min-h-0', fixed ? 'flex-none' : 'flex-none lg:min-h-[220px] lg:flex-1', bodyClassName ?? 'h-[340px] lg:h-auto')}>{children}</div>
      <figcaption className="px-5 pt-1.5 pb-3 text-[11px] leading-4 text-muted">
        <details data-caption className="group">
          <summary data-export-ignore className="inline-flex cursor-pointer list-none items-center gap-1 rounded py-0.5 text-ink-2 select-none hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight size={12} strokeWidth={2} aria-hidden className="transition-transform duration-150 group-open:rotate-90" />
            {notes ? 'Notes and sources' : 'Source'}
          </summary>
          <div className="pt-1">
            {notes && (
              <p>
                <span className="text-ink-2">Note:</span> {notes}
              </p>
            )}
            <p>
              <span className="text-ink-2">Source:</span> {source}
            </p>
          </div>
        </details>
      </figcaption>
    </figure>
  )
}
