'use client';
import { useEffect, useState } from 'react';
import { formatUnits } from 'viem';
import { config } from '@/lib/config';

interface Stats {
  vaults: number;
  withdrawals: number;
  tvl: Record<string, string>;
}

function short(v: string) {
  const n = Number(v);
  if (n === 0) return '0';
  if (n < 0.01) return n.toPrecision(2);
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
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
  const items: [string, string][] = [
    ['Vaults', s ? s.vaults.toLocaleString() : '—'],
    ['Withdrawals', s ? s.withdrawals.toLocaleString() : '—'],
    ['ETH secured', s ? short(formatUnits(BigInt(s.tvl.ETH ?? '0'), 18)) : '—'],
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
