'use client';
import Link from 'next/link';
import { WalletButton } from './WalletButton';
import { config } from '@/lib/config';

export function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-ink-800/80 bg-ink-950/75 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
        <Link href="/" className="flex items-center gap-2">
          <img src="/logo.svg" alt="" aria-hidden width={32} height={32} className="h-8 w-8 rounded-full ring-1 ring-accent/40" />
          <span className="text-lg font-bold tracking-[0.12em]">STOQ</span>
          {config.preset.testnet && <span className="rounded border border-warn/50 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-warn">Testnet</span>}
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-ink-300 md:flex">
          <Link href="/create/" className="hover:text-ink-100">Create vault</Link>
          <Link href="/vault/" className="hover:text-ink-100">My vault</Link>
          <Link href="/stocks/" className="hover:text-ink-100">Stocks</Link>
          <Link href="/stats/" className="hover:text-ink-100">Transparency</Link>
          <Link href="/docs/" className="hover:text-ink-100">Docs</Link>
        </nav>
        <WalletButton />
      </div>
    </header>
  );
}
