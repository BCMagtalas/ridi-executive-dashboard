import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, ChevronDown, CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react'
import { signed } from '../lib/format'
import { cx } from '../lib/cx'

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  const hasHeader = !!title || !!actions
  return (
    <section className={cx('rounded-xl bg-card shadow-card', className)}>
      {hasHeader && (
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-4">
          <div className="min-w-0">
            {title && <h2 className="text-[14px] leading-5 font-[550] tracking-[-0.005em] text-ink">{title}</h2>}
            {description && <p className="mt-0.5 max-w-2xl text-[12px] leading-[18px] text-muted">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('p-5', hasHeader && 'pt-4', bodyClassName)}>{children}</div>
    </section>
  )
}

/** Region code set as a small map-sheet plate. Used wherever a region is named. */
export function RegionTag({ code, selected, className }: { code: string; selected?: boolean; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex h-[18px] shrink-0 items-center rounded-[4px] px-1.5 font-mono text-[10.5px] leading-none font-medium tracking-[0.02em]',
        selected ? 'bg-accent text-card' : 'bg-raised text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line)]',
        className,
      )}
    >
      {code}
    </span>
  )
}

export function Stat({
  label,
  value,
  note,
  size = 'md',
}: {
  label: ReactNode
  value: ReactNode
  note?: ReactNode
  size?: 'md' | 'lg'
}) {
  return (
    <div className="min-w-0">
      <p className="text-[12px] leading-4 text-muted">{label}</p>
      <div
        className={cx(
          'num mt-1.5 font-[550] text-ink',
          size === 'lg' ? 'text-[22px] leading-7 tracking-[-0.02em]' : 'text-[14px] leading-5',
        )}
      >
        {value}
      </div>
      {note && <p className="mt-1 text-[12px] leading-4 text-muted">{note}</p>}
    </div>
  )
}

/** A row of stats divided by hairlines, the default way to show a few figures */
export function StatStrip({ children, cols = 3, flush }: { children: ReactNode; cols?: 2 | 3 | 4 | 5; flush?: boolean }) {
  const grid = {
    2: 'grid-cols-2',
    3: 'sm:grid-cols-3',
    4: 'grid-cols-2 lg:grid-cols-4',
    5: 'sm:grid-cols-3 lg:grid-cols-5',
  }[cols]
  const cells = Array.isArray(children) ? children : [children]
  return (
    <div className={cx('grid gap-px overflow-hidden bg-line', flush ? 'rounded-xl shadow-card' : 'rounded-lg ring-1 ring-line', grid)}>
      {cells.map((c, i) => (
        <div key={i} className={cx('bg-card', flush ? 'px-5 py-4' : 'px-4 py-3')}>
          {c}
        </div>
      ))}
    </div>
  )
}

/**
 * Signed difference. Changes over time are green or red; gaps against a
 * benchmark are `quiet`, so only shortfalls draw the eye.
 */
export function Delta({ value, quiet, className }: { value: number; quiet?: boolean; className?: string }) {
  const zero = Math.abs(value) < 0.0005
  const tone = zero ? 'text-muted' : value > 0 ? (quiet ? 'text-ink-2' : 'text-pos') : 'text-neg'
  // Changes carry an arrow as well as a colour, so the direction never rests on colour alone
  const Icon = quiet || zero ? null : value > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span className={cx('num inline-flex items-center gap-0.5', tone, className)}>
      {Icon && <Icon size="0.85em" strokeWidth={2.25} aria-hidden />}
      {signed(value)}
    </span>
  )
}

export type StatusKind = 'good' | 'warning' | 'critical'
const STATUS = {
  good: { Icon: CircleCheck, cls: 'bg-pos-soft text-pos' },
  warning: { Icon: TriangleAlert, cls: 'bg-warn-soft text-warn' },
  critical: { Icon: CircleAlert, cls: 'bg-neg-soft text-neg' },
}
/** A state in words with its icon and colour: good, warning or critical */
export function Status({ kind, children, className }: { kind: StatusKind; children: ReactNode; className?: string }) {
  const { Icon, cls } = STATUS[kind]
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12.5px] leading-5 font-[550] whitespace-nowrap', cls, className)}>
      <Icon size={13} strokeWidth={2.25} aria-hidden />
      {children}
    </span>
  )
}

export function Meter({ value, tone = 'accent', className }: { value: number; tone?: 'accent' | 'social' | 'neutral'; className?: string }) {
  const fill = { accent: 'bg-accent', social: 'bg-social', neutral: 'bg-ink-2' }[tone]
  return (
    <div className={cx('h-[3px] w-full overflow-hidden rounded-full bg-raised', className)}>
      <div className={cx('h-full rounded-full', fill)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  )
}

/**
 * Compact select with its label inside the control. A transparent native
 * select sits on top, so the platform picker and keyboard behaviour stay.
 */
export function Select<T extends string | number>({
  value,
  onChange,
  options,
  label,
  className,
  hideLabel,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
  className?: string
  hideLabel?: boolean
}) {
  const current = options.find((o) => o.value === value)
  return (
    <label
      className={cx(
        'relative inline-flex h-8 min-w-0 items-center gap-1.5 rounded-lg bg-card pr-7 pl-2.5 text-[13px] shadow-card transition-shadow duration-150 focus-within:ring-2 focus-within:ring-accent/30 hover:shadow-[0_1px_2px_rgb(15_15_20/0.06),0_0_0_1px_rgb(15_15_20/0.12)]',
        className,
      )}
    >
      {!hideLabel && <span className="shrink-0 text-muted">{label}</span>}
      <span className="truncate font-[500] text-ink">{current?.label}</span>
      <ChevronDown aria-hidden size={14} strokeWidth={1.75} className="pointer-events-none absolute right-2 text-muted" />
      <select
        aria-label={label}
        value={String(value)}
        onChange={(e) => {
          const match = options.find((o) => String(o.value) === e.target.value)
          if (match) onChange(match.value)
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  fill,
  className,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
  /** Stretch to the full row on phones, segments shared equally */
  fill?: boolean
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex h-8 shrink-0 rounded-lg', fill && 'max-sm:w-full', 'bg-raised p-[3px] shadow-[inset_0_0_0_1px_var(--color-line)]', className)}>
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cx(
              'rounded-md px-2.5 text-[12.5px] whitespace-nowrap transition-[color,background-color,box-shadow] duration-150',
              fill && 'max-sm:flex-1',
              active ? 'bg-card font-[500] text-ink shadow-card' : 'text-ink-2 hover:text-ink',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  className,
  type = 'button',
  ...rest
}: {
  children: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'secondary' | 'ghost'
  className?: string
  type?: 'button' | 'submit'
  'aria-label'?: string
  title?: string
  disabled?: boolean
}) {
  const styles = {
    primary: 'bg-accent text-card hover:bg-accent-hover',
    secondary: 'bg-card text-ink shadow-card hover:bg-raised',
    ghost: 'text-ink-2 hover:bg-raised hover:text-ink',
  }[variant]
  return (
    <button
      type={type}
      onClick={onClick}
      {...rest}
      className={cx(
        'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-[500] transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
        styles,
        className,
      )}
    >
      {children}
    </button>
  )
}

/** Plain-language reading of the figures */
export function Reading({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('text-[13.5px] leading-[22px] text-ink-2 [&_b]:font-[550] [&_b]:text-ink', className)}>{children}</p>
}

export function ChartTooltipBox({ title, rows }: { title: ReactNode; rows: { label: ReactNode; value: ReactNode; color?: string; dashed?: boolean }[] }) {
  return (
    <div className="min-w-44 rounded-lg bg-card px-3 py-2.5 text-[12px] shadow-pop">
      <div className="mb-1 font-[550] text-ink">{title}</div>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4 leading-[22px]">
          <span className="flex items-center gap-2 text-ink-2">
            {r.color && (
              <span
                aria-hidden
                className="inline-block w-2.5 border-t-2"
                style={{ borderColor: r.color, borderStyle: r.dashed ? 'dashed' : 'solid' }}
              />
            )}
            {r.label}
          </span>
          <span className="num text-[12px] font-[550] text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

export function LegendItem({ color, label, dashed, dot }: { color: string; label: ReactNode; dashed?: boolean; dot?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-2">
      {dot ? (
        <span aria-hidden className="size-2 rounded-[2px]" style={{ background: color }} />
      ) : (
        <span aria-hidden className="inline-block w-3.5 border-t-2" style={{ borderColor: color, borderStyle: dashed ? 'dashed' : 'solid' }} />
      )}
      {label}
    </span>
  )
}

/** Compact table for side panels: first column left, the rest right-aligned figures */
export function MiniTable({
  caption,
  head,
  rows,
}: {
  caption?: ReactNode
  head: ReactNode[]
  rows: { key: string; cells: ReactNode[]; strong?: boolean }[]
}) {
  return (
    <div>
      {caption && <p className="mb-1 text-[13px] text-ink-2">{caption}</p>}
      <table className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-[11.5px] text-muted">
            {head.map((h, i) => (
              <th key={i} scope="col" className={cx('pb-1 font-normal', i === 0 ? 'text-left' : 'pl-2 text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={cx('border-b border-line last:border-0', r.strong ? 'bg-accent-soft font-[550] text-ink' : 'text-ink-2')}>
              {r.cells.map((c, i) => (
                <td key={i} className={cx('py-1', i === 0 ? 'text-left' : 'num pl-2 text-right whitespace-nowrap')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
