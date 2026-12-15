'use client';
import { useEffect, useState } from 'react';
import { formatUnits } from 'viem';
import { Card, Notice, Stat } from '@/components/ui';
import { config } from '@/lib/config';

interface Stats {
  vaults: number;
  withdrawals: number;
  tvl: Record<string, string>;
  indexedToBlock: string | null;
}

export default function StatsPage() {
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!config.indexerUrl) return;
    fetch(`${config.indexerUrl}/stats`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setS)
      .catch((e) => setErr(String(e)));
  }, []);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Transparency</h1>
        <p className="mt-1 text-sm text-ink-300">Public figures computed from on-chain data by the Stoq indexer. Anyone can recompute them from the chain.</p>
      </div>
      {!config.indexerUrl && <Notice tone="info">No indexer is configured for this deployment yet.</Notice>}
      {err && <Notice tone="danger">Could not load statistics: {err}</Notice>}
      {s && (
        <div className="grid gap-4 md:grid-cols-4">
          <Card><Stat label="Vaults" value={s.vaults.toLocaleString()} /></Card>
          <Card><Stat label="Withdrawals" value={s.withdrawals.toLocaleString()} /></Card>
          <Card><Stat label="TVL — ETH" value={formatUnits(BigInt(s.tvl.ETH ?? '0'), 18)} /></Card>
          {config.usdg && s.tvl[config.usdg] !== undefined && <Card><Stat label="TVL — USDG" value={formatUnits(BigInt(s.tvl[config.usdg]!), 6)} /></Card>}
        </div>
      )}
      {s?.indexedToBlock && <p className="text-xs text-ink-400">Indexed up to block {s.indexedToBlock}.</p>}
      <Card title="Contracts">
        <ul className="space-y-1 text-sm text-ink-300">
          {([
            ['Factory', config.factory],
            ['Emergency registry', config.registry],
            ['Governance timelock (2-day delay)', config.timelock],
            ['Governance Safe (2-of-2 multisig)', config.safe],
          ] as const).map(([label, a]) => (
            <li key={label}>
              {label}:{' '}
              {a && config.chain.blockExplorers ? (
                <a className="font-mono text-accent underline" href={`${config.chain.blockExplorers.default.url}/address/${a}`} target="_blank" rel="noreferrer">{a}</a>
              ) : (
                <code className="font-mono">{a ?? 'not deployed'}</code>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
