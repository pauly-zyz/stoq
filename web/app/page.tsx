import Link from 'next/link';
import { LiveStats } from '@/components/LiveStats';
import { MerkleArt } from '@/components/MerkleArt';
import { Reveal } from '@/components/Reveal';
import { config } from '@/lib/config';

const icon = {
  seed: <path d="M7 10V7a5 5 0 0 1 10 0v3M5 10h14v10H5z M12 14v3" />,
  keys: <path d="M4 6h4v4H4zM10 6h4v4h-4zM16 6h4v4h-4zM4 14h4v4H4zM10 14h4v4h-4zM16 14h4v4h-4z" />,
  sign: <path d="M4 17l5-5 3 3 8-8M14 7h6v6" />,
  shield: <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z M9 12l2 2 4-4" />,
  replay: <path d="M4 4v6h6M20 20v-6h-6M5 15a8 8 0 0 0 14 1M19 9A8 8 0 0 0 5 8" />,
  lock: <path d="M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3" />,
};

function Icon({ d }: { d: React.ReactNode }) {
  return (
    <span className="grid h-10 w-10 place-items-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {d}
      </svg>
    </span>
  );
}

const steps = [
  { n: '01', i: icon.seed, t: 'A separate post-quantum seed', d: 'You create a new 24-word recovery phrase in your browser. It is not your wallet seed and never leaves your device.' },
  { n: '02', i: icon.keys, t: '1,024 one-time keys', d: 'Your browser derives 1,024 hash-based (WOTS+) keys and commits to them with a single Merkle root. Only that root goes on-chain.' },
  { n: '03', i: icon.sign, t: 'Every withdrawal is signed', d: 'The vault releases funds only for a valid WOTS+ signature. Who sends the transaction — your wallet or a relayer — does not matter.' },
];

const protects = [
  { i: icon.shield, t: 'Wallet key stolen?', d: 'Funds inside your vault stay put. Your regular (ECDSA) wallet only pays gas; it cannot authorize anything.' },
  { i: icon.replay, t: 'No replays', d: 'Each signature is bound to one action, one vault, one chain and one nonce, and each key is burned after one use.' },
  { i: icon.lock, t: 'Not even the team', d: 'There is no admin function that can move your funds, and the vault contract cannot be upgraded.' },
];

const ticker = ['No admin keys', 'WOTS+ one-time signatures', '1,024 keys per set', 'Merkle root on-chain', 'Gasless ETH withdrawals', 'Optional withdrawal timelock', 'Source verified on Sourcify', 'ETH + USDG', 'Robinhood stock tokens'];

export default function Landing() {
  return (
    <div className="space-y-24">
      <section className="relative">
        <div aria-hidden className="bg-grid pointer-events-none absolute -inset-x-20 -top-16 bottom-0 -z-10" />
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="orb orb-1 -left-24 top-0 h-80 w-80 bg-accent/20" />
          <div className="orb orb-2 right-0 top-24 h-96 w-96 bg-accent-strong/10" />
        </div>
        <div className="grid gap-12 pt-8 md:grid-cols-[1.15fr_1fr] md:items-center">
          <div>
            <p className="anim-fade-up mb-5 inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.18em] text-accent">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-ok" /> {config.preset.testnet ? `Testnet · ${config.chain.name}` : `Live on ${config.chain.name}`}
            </p>
            <h1 className="anim-fade-up delay-1 text-4xl font-bold leading-[1.08] tracking-tight md:text-6xl">
              Assets in your vault stay <span className="text-gold">safe</span> even if your wallet key is compromised.
            </h1>
            <p className="anim-fade-up delay-2 mt-6 max-w-xl text-lg text-ink-300">
              Stoq is a personal vault for ETH, USDG and Robinhood stock tokens. Moving funds out takes a hash-based one-time signature (WOTS+), verified on-chain — a
              scheme that does not rely on the elliptic-curve math quantum computers are expected to break.
            </p>
            <div className="anim-fade-up delay-3 mt-9 flex flex-wrap items-center gap-3">
              <Link href="/create/" className="btn-shine rounded-xl bg-accent px-6 py-3 text-sm font-semibold text-ink-950 shadow-[0_8px_30px_-8px_rgba(245,184,65,0.6)] transition hover:bg-accent-strong">
                Create a vault
              </Link>
              <Link href="/vault/" className="rounded-xl border border-ink-600 bg-ink-900/60 px-6 py-3 text-sm font-semibold transition hover:border-accent/50">
                Open my vault
              </Link>
              <Link href="/docs/" className="px-2 py-3 text-sm text-ink-300 underline-offset-4 hover:text-ink-100 hover:underline">How it works →</Link>
            </div>
          </div>
          <div className="anim-fade-up delay-4 relative rounded-2xl border border-ink-700 bg-ink-900/70 p-5 shadow-[0_30px_80px_-40px_rgba(245,184,65,0.35)]">
            <MerkleArt />
            <div className="mt-2 rounded-xl border border-ink-700 bg-ink-950/80 p-4 font-mono text-[11px] leading-relaxed text-ink-300">
              <div><span className="text-accent">leaf</span> = WOTS+.recover(signature, message)</div>
              <div><span className="text-accent">require</span> merkle(leaf, path) == root</div>
              <div><span className="text-accent">require</span> !used[leafIndex]</div>
              <div className="mt-1 text-ink-400">// no owner · no admin · no upgrade</div>
            </div>
          </div>
        </div>
        <Reveal className="mt-14">
          <LiveStats />
        </Reveal>
      </section>

      <div className="marquee relative -mx-5 overflow-hidden border-y border-ink-800 bg-ink-900/40 py-4 [mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]">
        <div className="marquee-track gap-10 pr-10 font-mono text-sm uppercase tracking-[0.18em] text-ink-400">
          {[0, 1].map((dup) => (
            <div key={dup} className="flex shrink-0 items-center gap-10" aria-hidden={dup === 1}>
              {ticker.map((t) => (
                <span key={t} className="flex items-center gap-10 whitespace-nowrap">
                  {t}
                  <span className="h-1.5 w-1.5 rotate-45 bg-accent/70" />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <section>
        <Reveal>
        <h2 className="text-center text-3xl font-bold tracking-tight">How it works</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-ink-300">Three steps, all in your browser. Nothing secret is ever sent to a server.</p>
        </Reveal>
        <Reveal stagger className="mt-10 grid gap-4 md:grid-cols-3">
          {steps.map((s) => (
            <div key={s.n} className="card-glow rounded-2xl border border-ink-700 bg-ink-900/70 p-6">
              <div className="flex items-center justify-between">
                <Icon d={s.i} />
                <span className="font-mono text-xs text-ink-400">{s.n}</span>
              </div>
              <h3 className="mt-5 text-lg font-semibold">{s.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-300">{s.d}</p>
            </div>
          ))}
        </Reveal>
      </section>

      <Reveal stagger className="grid gap-6 md:grid-cols-[1.4fr_1fr]">
        <div className="rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/10 to-transparent p-7">
          <h3 className="text-xl font-semibold">What Stoq protects</h3>
          <div className="mt-6 space-y-5">
            {protects.map((p) => (
              <div key={p.t} className="flex gap-4">
                <Icon d={p.i} />
                <div>
                  <div className="font-semibold">{p.t}</div>
                  <p className="mt-1 text-sm text-ink-300">{p.d}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-ink-700 bg-ink-900/70 p-7">
          <h3 className="text-xl font-semibold">What it does not protect</h3>
          <ul className="mt-5 list-disc space-y-3 pl-5 text-sm text-ink-300">
            <li>Robinhood Chain itself and the token contracts you hold still use ECDSA. Stoq does not make them quantum-resistant.</li>
            <li>Issuer actions: Robinhood can pause, block or burn its stock tokens, and token issuers can freeze their own tokens — even inside your vault.</li>
            <li>Assets outside your vault, and your Stoq recovery phrase if it is stolen.</li>
            <li>Bugs: the contracts have not been externally audited yet.</li>
          </ul>
          <Link href="/docs/#threat-model" className="mt-5 inline-block text-sm text-accent hover:underline">Read the full threat model →</Link>
        </div>
      </Reveal>

      <Reveal><section className="relative overflow-hidden rounded-3xl border border-accent/30 bg-gradient-to-r from-accent/15 via-ink-900 to-ink-900 px-8 py-12 text-center md:px-16">
        <img src="/logo.svg" alt="" aria-hidden className="orb-1 pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full opacity-20" />
        <h2 className="text-3xl font-bold tracking-tight">Open your vault in a few minutes</h2>
        <p className="mx-auto mt-3 max-w-xl text-ink-300">Write down 24 words, let your browser build 1,024 one-time keys, and deploy. Deposits are free from any wallet or exchange.</p>
        <Link href="/create/" className="btn-shine mt-7 inline-block rounded-xl bg-accent px-7 py-3 text-sm font-semibold text-ink-950 transition hover:bg-accent-strong">
          Create a vault
        </Link>
      </section></Reveal>
    </div>
  );
}
