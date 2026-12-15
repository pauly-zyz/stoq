import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import { Providers } from '@/components/Providers';
import { Nav } from '@/components/Nav';
import { config, deployed } from '@/lib/config';

export const metadata: Metadata = {
  title: 'Stoq — post-quantum vault',
  description: 'A vault for ETH, USDG and tokenized stocks on Robinhood Chain, authorized only by hash-based (WOTS+) signatures.',
  referrer: 'no-referrer',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">
        <Providers>
          <Nav />
          {!deployed && (
            <div className="border-b border-warn/30 bg-warn/10 px-5 py-2 text-center text-xs text-ink-100">
              Contracts are not deployed on {config.chain.name} yet. You can generate and verify keys locally; deposits and withdrawals are disabled.
            </div>
          )}
          {deployed && !config.preset.testnet && (
            <div className="border-b border-danger/40 bg-danger/10 px-5 py-2 text-center text-xs text-ink-100">
              Live on {config.chain.name} mainnet. The contracts have <strong>not been externally audited</strong>. Only deposit amounts you can afford to lose.
            </div>
          )}
          <main className="mx-auto max-w-6xl px-5 py-10">{children}</main>
          <footer className="border-t border-ink-800 py-8 text-xs text-ink-400">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5">
              <span>{config.preset.testnet ? 'Stoq is unaudited software on testnet. Use test funds only.' : 'Stoq is unaudited software. Use small amounts only.'}</span>
              <span>
                Network: {config.chain.name} (chain ID {config.chain.id}) ·{' '}
                <Link href="/docs/#network" className="underline hover:text-ink-100">sources</Link>
              </span>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
