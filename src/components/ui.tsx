import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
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
  return (
    <section className={cx('rounded-xl border border-line bg-card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 pt-5 md:px-6">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-medium leading-6 text-ink">{title}</h2>}
            {description && <p className="mt-0.5 max-w-2xl text-[13px] leading-5 text-ink-2">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-end gap-3">{actions}</div>}
        </header>
      )}
      <div className={cx('p-5 md:p-6', (!!title || !!actions) && 'pt-4 md:pt-5', bodyClassName)}>{children}</div>
    </section>
  )
}

/** Region code set as a small map-sheet plate. Used wherever a region is named. */
export function RegionTag({ code, selected, className }: { code: string; selected?: boolean; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex h-5 shrink-0 items-center rounded-[4px] border px-1.5 font-mono text-[11px] font-medium leading-none tracking-[0.02em]',
        selected ? 'border-accent bg-accent text-white' : 'border-line-strong bg-card text-ink-2',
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
      <p className="text-[13px] leading-5 text-ink-2">{label}</p>
      <p
        className={cx(
          'num mt-1 font-medium text-ink',
          size === 'lg' ? 'text-[28px] leading-8 tracking-[-0.01em]' : 'text-[18px] leading-6',
        )}
      >
        {value}
      </p>
      {note && <p className="mt-1 text-[12px] leading-4 text-muted">{note}</p>}
    </div>
  )
}

/** A row of stats divided by hairlines, the default way to show a few figures */
export function StatStrip({ children, cols = 3 }: { children: ReactNode; cols?: 2 | 3 | 4 | 5 }) {
  const grid = {
    2: 'sm:grid-cols-2',
    3: 'sm:grid-cols-3',
    4: 'sm:grid-cols-2 lg:grid-cols-4',
    5: 'sm:grid-cols-3 lg:grid-cols-5',
  }[cols]
  return (
    <div className={cx('grid gap-px overflow-hidden rounded-lg border border-line bg-line', grid)}>
      {Array.isArray(children)
        ? children.map((c, i) => (
            <div key={i} className="bg-card p-4">
              {c}
            </div>
          ))
        : <div className="bg-card p-4">{children}</div>}
    </div>
  )
}

export function Delta({ value, suffix, className }: { value: number; suffix?: string; className?: string }) {
  const tone = Math.abs(value) < 0.0005 ? 'text-ink-2' : value > 0 ? 'text-pos' : 'text-neg'
  return (
    <span className={cx('num', tone, className)}>
      {signed(value)}
      {suffix && <span className="text-muted"> {suffix}</span>}
    </span>
  )
}

export function Meter({ value, tone = 'accent', className }: { value: number; tone?: 'accent' | 'social' | 'neutral'; className?: string }) {
  const fill = { accent: 'bg-accent', social: 'bg-social', neutral: 'bg-ink-2' }[tone]
  return (
    <div className={cx('h-1 w-full overflow-hidden rounded-full bg-raised', className)}>
      <div className={cx('h-full rounded-full', fill)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  )
}

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-[12px] leading-4 text-ink-2">{label}</span>
      {children}
    </label>
  )
}

export function Select<T extends string | number>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
  className?: string
}) {
  return (
    <Field label={label} className={className}>
      <span className="relative">
        <select
          value={String(value)}
          onChange={(e) => {
            const raw = e.target.value
            const match = options.find((o) => String(o.value) === raw)
            if (match) onChange(match.value)
          }}
          className="h-9 w-full appearance-none truncate rounded-lg border border-line-strong bg-card pr-8 pl-3 text-[14px] text-ink transition-colors duration-150 hover:border-ink/25"
        >
          {options.map((o) => (
            <option key={String(o.value)} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          size={16}
          strokeWidth={1.5}
          className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted"
        />
      </span>
    </Field>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12px] leading-4 text-ink-2">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex h-9 rounded-lg bg-raised p-0.5">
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
                'rounded-md px-3 text-[13px] whitespace-nowrap transition-colors duration-150',
                active ? 'bg-card text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-line' : 'text-ink-2 hover:text-ink',
              )}
            >
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  className,
  type = 'button',
}: {
  children: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'secondary' | 'ghost'
  className?: string
  type?: 'button' | 'submit'
}) {
  const styles = {
    primary: 'bg-accent text-white hover:bg-accent-hover',
    secondary: 'border border-line-strong bg-card text-ink hover:bg-raised',
    ghost: 'text-ink-2 hover:bg-raised hover:text-ink',
  }[variant]
  return (
    <button
      type={type}
      onClick={onClick}
      className={cx(
        'inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98]',
        styles,
        className,
      )}
    >
      {children}
    </button>
  )
}

/** Plain-language reading of the figures, set apart from the chrome by a rule */
export function Reading({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('border-l-2 border-accent pl-3 text-[14px] leading-6 text-ink', className)}>{children}</p>
}

export function ChartTooltipBox({ title, rows }: { title: ReactNode; rows: { label: ReactNode; value: ReactNode; color?: string; dashed?: boolean }[] }) {
  return (
    <div className="min-w-44 rounded-lg border border-line bg-card px-3 py-2.5 text-[13px] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
      <div className="mb-1.5 font-medium text-ink">{title}</div>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4 leading-6">
          <span className="flex items-center gap-2 text-ink-2">
            {r.color && (
              <span
                aria-hidden
                className="inline-block w-3 border-t-2"
                style={{ borderColor: r.color, borderStyle: r.dashed ? 'dashed' : 'solid' }}
              />
            )}
            {r.label}
          </span>
          <span className="num font-mono text-[12px] text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

export function LegendItem({ color, label, dashed, dot }: { color: string; label: ReactNode; dashed?: boolean; dot?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 text-[12px] text-ink-2">
      {dot ? (
        <span aria-hidden className="size-2 rounded-full" style={{ background: color }} />
      ) : (
        <span aria-hidden className="inline-block w-4 border-t-2" style={{ borderColor: color, borderStyle: dashed ? 'dashed' : 'solid' }} />
      )}
      {label}
    </span>
  )
}
