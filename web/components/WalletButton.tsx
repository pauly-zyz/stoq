'use client';
import { useEffect, useRef, useState } from 'react';
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain, type Connector } from 'wagmi';
import { Button } from './ui';
import { config } from '@/lib/config';

// Wallet apps with a built-in browser: opening the site there gives the page an injected wallet.
function walletAppLinks() {
  const host = typeof window === 'undefined' ? 'stoq-alpha.vercel.app' : window.location.host + window.location.pathname;
  const url = typeof window === 'undefined' ? 'https://stoq-alpha.vercel.app' : window.location.href;
  return [
    { name: 'MetaMask', href: `https://metamask.app.link/dapp/${host}` },
    { name: 'Coinbase Wallet', href: `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}` },
    { name: 'Trust Wallet', href: `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(url)}` },
  ];
}

function errorText(e: unknown): string {
  const err = e as { code?: number; shortMessage?: string; message?: string; cause?: { code?: number } };
  const code = err?.code ?? err?.cause?.code;
  if (code === 4001) return 'You rejected the request in your wallet.';
  if (code === -32002) return 'Your wallet already has a pending request. Open the wallet and approve or reject it.';
  if (/provider not found/i.test(err?.message ?? '')) return 'No wallet was found in this browser.';
  return err?.shortMessage ?? err?.message?.split('\n')[0] ?? 'Could not connect.';
}

export function WalletButton() {
  const conn = useConnection();
  const connectors = useConnectors();
  const { mutate: connect, isPending } = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: switchChain, isPending: switching } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [hasInjected, setHasInjected] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHasInjected(typeof window !== 'undefined' && !!(window as { ethereum?: unknown }).ethereum);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (conn.status === 'connected' && conn.address) {
    const wrong = conn.chainId !== config.chain.id;
    return (
      <div className="flex items-center gap-2">
        {wrong && (
          <Button
            variant="ghost"
            disabled={switching}
            onClick={() => {
              setError('');
              switchChain({ chainId: config.chain.id }, { onError: (e) => setError(errorText(e)) });
            }}
          >
            {switching ? 'Check your wallet…' : `Switch to ${config.chain.name}`}
          </Button>
        )}
        <Button variant="ghost" onClick={() => disconnect()} title="Gas wallet (ECDSA). It pays fees but cannot authorize vault actions. Click to disconnect.">
          {conn.address.slice(0, 6)}…{conn.address.slice(-4)}
        </Button>
        {error && <span className="hidden max-w-56 text-xs text-warn md:inline">{error}</span>}
      </div>
    );
  }

  // EIP-6963 wallets announce themselves by name; the generic "Injected" entry covers older wallets.
  const named = connectors.filter((c) => c.id !== 'injected');
  const list: Connector[] = named.length > 0 ? named : connectors.filter(() => hasInjected);

  function pick(c: Connector) {
    setError('');
    connect(
      { connector: c, chainId: config.chain.id },
      {
        onSuccess: () => setOpen(false),
        onError: (e) => setError(errorText(e)),
      },
    );
  }

  return (
    <div className="relative" ref={box}>
      <Button variant="ghost" disabled={isPending} onClick={() => { setError(''); setOpen((o) => !o); }}>
        {isPending ? 'Check your wallet…' : 'Connect gas wallet'}
      </Button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 rounded-2xl border border-ink-700 bg-ink-900 p-4 shadow-2xl">
          <p className="text-xs text-ink-400">
            Your gas wallet only pays network fees. It cannot move funds out of your vault — only your 24-word Stoq phrase can.
          </p>
          {list.length > 0 ? (
            <div className="mt-3 space-y-2">
              {list.map((c) => (
                <button
                  key={c.uid}
                  disabled={isPending}
                  onClick={() => pick(c)}
                  className="flex w-full items-center gap-3 rounded-xl border border-ink-700 bg-ink-950 px-3 py-2.5 text-left text-sm font-medium transition hover:border-accent/60 disabled:opacity-50"
                >
                  {c.icon ? <img src={c.icon} alt="" className="h-6 w-6 rounded-md" /> : <span className="grid h-6 w-6 place-items-center rounded-md bg-ink-700 text-xs">W</span>}
                  {c.id === 'injected' ? 'Browser wallet' : c.name}
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-3 space-y-3 text-sm">
              <p className="text-ink-100">No wallet found in this browser.</p>
              <p className="text-ink-300">
                On a computer, install a wallet extension such as MetaMask or Rabby and reload. On a phone, open this page inside your wallet app:
              </p>
              <div className="grid gap-2">
                {walletAppLinks().map((w) => (
                  <a key={w.name} href={w.href} className="rounded-xl border border-ink-700 bg-ink-950 px-3 py-2.5 font-medium transition hover:border-accent/60">
                    Open in {w.name}
                  </a>
                ))}
              </div>
            </div>
          )}
          {error && <p className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-ink-100">{error}</p>}
          <p className="mt-3 text-[11px] text-ink-400">
            Network: {config.chain.name} (chain ID {config.chain.id}). Your wallet will ask to add or switch to it.
          </p>
        </div>
      )}
    </div>
  );
}
