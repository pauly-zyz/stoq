'use client';
import { useEffect, useRef, useState } from 'react';
import { formatUnits } from 'viem';
import { config } from '@/lib/config';

interface Stats {
  vaults: number;
  withdrawals: number;
  tvl: Record<string, string>;
  stocks?: { usd: string } | null;
}

function short(v: string) {
  const n = Number(v);
  if (n === 0) return '0';
  if (n < 0.01) return n.toPrecision(2);
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/** Counts up from 0 to `to` once the value is known. Keeps the final value's formatting. */
function CountUp({ to, format }: { to: number; format: (n: number) => string }) {
  const [v, setV] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setV(to);
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 1400);
      setV(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [to]);
  return <>{format(v >= to ? to : v)}</>;
}

export function LiveStats() {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    if (!config.indexerUrl) return;
    fetch(`${config.indexerUrl}/stats`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setS)
      .catch(() => setS(null));
  }, []);
  const int = (n: number) => Math.round(n).toLocaleString();
  const eth = s ? Number(formatUnits(BigInt(s.tvl.ETH ?? '0'), 18)) : 0;
  const items: [string, React.ReactNode][] = [
    ['Vaults', s ? <CountUp to={s.vaults} format={int} /> : '—'],
    ['Stocks secured', s?.stocks ? <CountUp to={Number(s.stocks.usd)} format={(n) => n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })} /> : '—'],
    ['ETH secured', s ? <CountUp to={eth} format={(n) => (n >= eth ? short(String(eth)) : n.toFixed(eth < 0.01 ? 5 : 2))} /> : '—'],
    ['Admin keys over funds', 'None'],
  ];
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-ink-700 bg-ink-900/60 md:grid-cols-4">
      {items.map(([k, v], i) => (
        <div key={k} className={`p-5 ${i > 0 ? 'border-ink-700 md:border-l' : ''} ${i % 2 === 1 ? 'border-l' : ''} ${i >= 2 ? 'border-t md:border-t-0' : ''}`}>
          <div className="text-xs uppercase tracking-wider text-ink-400">{k}</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-ink-100">{v}</div>
        </div>
      ))}
    </div>
  );
}
