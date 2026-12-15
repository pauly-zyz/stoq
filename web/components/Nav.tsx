'use client';
import Link from 'next/link';
import { WalletButton } from './WalletButton';
import { config } from '@/lib/config';

export function Nav() {
  return (
    <header className="border-b border-ink-800 bg-ink-950/90">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
        <Link href="/" className="flex items-center gap-2">
          <span aria-hidden className="grid h-7 w-7 place-items-center rounded-md border border-accent/60 font-mono text-xs text-accent">S</span>
          <span className="font-semibold tracking-tight">Stoq</span>
          {config.preset.testnet && <span className="rounded border border-warn/50 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-warn">Testnet</span>}
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-ink-300 md:flex">
          <Link href="/create/" className="hover:text-ink-100">Create vault</Link>
          <Link href="/vault/" className="hover:text-ink-100">My vault</Link>
          <Link href="/stats/" className="hover:text-ink-100">Transparency</Link>
          <Link href="/docs/" className="hover:text-ink-100">Docs</Link>
        </nav>
        <WalletButton />
      </div>
    </header>
  );
}
