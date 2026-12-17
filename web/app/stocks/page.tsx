'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Card, Input, Notice } from '@/components/ui';
import { config } from '@/lib/config';
import { usd, useStocks } from '@/lib/stocks';

export default function StocksPage() {
  const { stocks, error } = useStocks();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return stocks.filter((x) => !s || x.symbol.toLowerCase().includes(s) || x.name.toLowerCase().includes(s));
  }, [stocks, q]);
  const explorer = config.chain.blockExplorers?.default.url;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Stocks you can keep in a Stoq vault</h1>
        <p className="mt-2 max-w-3xl text-ink-300">
          Every Robinhood stock token on {config.chain.name}{stocks.length ? ` — ${stocks.length} today` : ''}. The list comes from Robinhood&apos;s official API and each
          address is checked on-chain against Robinhood&apos;s stock-token contract before it is shown. New tokens appear here automatically when Robinhood lists them.
        </p>
      </div>
      <Notice tone="info" title="Issued by Robinhood">
        Robinhood can pause transfers, block addresses and burn its stock tokens, including inside a vault. Your Stoq keys stop anyone else from moving them; they cannot override the issuer.
      </Notice>
      {!config.stocksUrl && <Notice tone="info">Stock tokens are only available on Robinhood Chain mainnet.</Notice>}
      {error && <Notice tone="warn">The stock list is unavailable right now ({error}).</Notice>}
      <div className="flex flex-wrap items-end gap-4">
        <Input className="w-72" label="Search" placeholder="TSLA, Apple, ETF…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Link href="/vault/" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-ink-950 hover:bg-accent-strong">Deposit into my vault</Link>
      </div>
      <Card>
        {stocks.length === 0 && !error && <p className="text-sm text-ink-400">Loading…</p>}
        <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((x) => (
            <div key={x.address} className="flex items-center justify-between gap-3 border-b border-ink-800 py-2.5">
              <div className="min-w-0">
                <div className="font-semibold">
                  {x.symbol}
                  {x.halted && <span className="ml-2 rounded border border-warn/50 px-1 text-[10px] uppercase text-warn">halted</span>}
                </div>
                <div className="truncate text-xs text-ink-400" title={x.name}>{x.name}</div>
              </div>
              <div className="text-right">
                <div className="tabular-nums">{x.price ? usd(Number(x.price)) : '—'}</div>
                {explorer && <a className="text-[11px] text-ink-400 hover:text-accent" target="_blank" rel="noreferrer" href={`${explorer}/token/${x.address}`}>contract ↗</a>}
              </div>
            </div>
          ))}
        </div>
        {stocks.length > 0 && list.length === 0 && <p className="text-sm text-ink-400">No match.</p>}
      </Card>
      <p className="text-xs text-ink-400">Price per token = Robinhood bid/ask midpoint × the token&apos;s corporate-action multiplier, delayed up to ~30 s. Not investment advice.</p>
    </div>
  );
}
