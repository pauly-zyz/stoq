'use client';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

export function Card({ title, children, className = '', right }: { title?: ReactNode; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={`rounded-xl border border-ink-700 bg-ink-900/80 p-5 ${className}`}>
      {(title || right) && (
        <div className="mb-4 flex items-center justify-between gap-4">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-300">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({ variant = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' }) {
  const v = {
    primary: 'bg-accent text-ink-950 hover:bg-accent-strong disabled:bg-ink-700 disabled:text-ink-400',
    ghost: 'border border-ink-600 text-ink-100 hover:border-ink-400 disabled:text-ink-400',
    danger: 'bg-danger/90 text-ink-950 hover:bg-danger disabled:bg-ink-700 disabled:text-ink-400',
  }[variant];
  return <button {...p} className={`rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed ${v} ${className}`} />;
}

export function Input({ label, hint, className = '', ...p }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="mb-1 block text-xs font-medium text-ink-300">{label}</span>}
      <input
        {...p}
        className="w-full rounded-lg border border-ink-600 bg-ink-950 px-3 py-2 text-sm text-ink-100 outline-none placeholder:text-ink-400 focus:border-accent"
      />
      {hint && <span className="mt-1 block text-xs text-ink-400">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = 'info', title, children }: { tone?: 'info' | 'warn' | 'danger' | 'ok'; title?: string; children: ReactNode }) {
  const t = {
    info: 'border-ink-600 bg-ink-850 text-ink-100',
    warn: 'border-warn/50 bg-warn/10 text-ink-100',
    danger: 'border-danger/60 bg-danger/10 text-ink-100',
    ok: 'border-accent/50 bg-accent/10 text-ink-100',
  }[tone];
  return (
    <div role={tone === 'danger' || tone === 'warn' ? 'alert' : undefined} className={`rounded-lg border px-4 py-3 text-sm ${t}`}>
      {title && <div className="mb-1 font-semibold">{title}</div>}
      <div className="text-ink-300 [&_strong]:text-ink-100">{children}</div>
    </div>
  );
}

export function Progress({ value, max }: { value: number; max: number }) {
  const pct = max === 0 ? 0 : Math.round((value / max) * 100);
  return (
    <div className="w-full" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className="h-2 w-full overflow-hidden rounded-full bg-ink-700">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 text-xs text-ink-400">
        {value} / {max} keys ({pct}%)
      </div>
    </div>
  );
}

export function Mono({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <code className={`break-all font-mono text-xs text-ink-300 ${className}`}>{children}</code>;
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-ink-400">{label}</div>
      <div className="mt-1 text-xl font-semibold text-ink-100">{value}</div>
      {sub && <div className="text-xs text-ink-400">{sub}</div>}
    </div>
  );
}
