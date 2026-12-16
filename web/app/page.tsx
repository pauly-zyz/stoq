import Link from 'next/link';

const steps = [
  { n: '01', t: 'A separate post-quantum seed', d: 'You create a new 24-word recovery phrase in your browser. It is not your wallet seed and never leaves your device.' },
  { n: '02', t: '1,024 one-time keys', d: 'Your browser derives 1,024 hash-based (WOTS+) keys and commits to them with a single Merkle root. Only that root goes on-chain.' },
  { n: '03', t: 'Every withdrawal is signed', d: 'The vault releases funds only for a valid WOTS+ signature. Who sends the transaction — your wallet or a relayer — does not matter.' },
];

export default function Landing() {
  return (
    <div className="space-y-20">
      <section className="grid gap-10 pt-6 md:grid-cols-[1.3fr_1fr] md:items-center">
        <div>
          <p className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-accent">Post-quantum custody · Robinhood Chain</p>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-5xl">
            Assets in your vault stay safe even if your regular wallet key is compromised.
          </h1>
          <p className="mt-5 max-w-xl text-base text-ink-300">
            Stoq is a personal vault for ETH and USDG on Robinhood Chain. Moving funds out requires a hash-based one-time signature
            (WOTS+), verified on-chain — a scheme that does not rely on the elliptic-curve math that quantum computers are expected to break.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/create/" className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-ink-950 hover:bg-accent-strong">Create a vault</Link>
            <Link href="/vault/" className="rounded-lg border border-ink-600 px-5 py-2.5 text-sm font-semibold hover:border-ink-400">Open my vault</Link>
            <Link href="/docs/" className="px-2 py-2.5 text-sm text-ink-300 underline-offset-4 hover:text-ink-100 hover:underline">How it works</Link>
          </div>
        </div>
        <div className="rounded-xl border border-ink-700 bg-ink-900 p-6 font-mono text-xs leading-relaxed text-ink-300">
          <div className="mb-3 text-ink-400">// what the vault checks on every withdrawal</div>
          <div><span className="text-accent">message</span> = keccak256(WITHDRAW, chainId, vault, nonce, payload)</div>
          <div><span className="text-accent">leaf</span> = WOTS+.recover(signature, message)</div>
          <div><span className="text-accent">require</span> merkle(leaf, path) == root</div>
          <div><span className="text-accent">require</span> !used[leafIndex]; used[leafIndex] = true</div>
          <div className="mt-3 text-ink-400">// no owner · no admin · no upgrade</div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {steps.map((s) => (
          <div key={s.n} className="rounded-xl border border-ink-700 bg-ink-900/70 p-6">
            <div className="font-mono text-xs text-accent">{s.n}</div>
            <h3 className="mt-3 font-semibold">{s.t}</h3>
            <p className="mt-2 text-sm text-ink-300">{s.d}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-accent/30 bg-accent/5 p-6">
          <h3 className="font-semibold">What Stoq protects</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-ink-300">
            <li>Funds inside your vault if your regular (ECDSA) wallet key is stolen or broken.</li>
            <li>Against replays: every signature is bound to one action, one vault, one chain and one nonce.</li>
            <li>Against the team: there is no admin function that can move your funds, and the vault cannot be upgraded.</li>
          </ul>
        </div>
        <div className="rounded-xl border border-ink-700 bg-ink-900/70 p-6">
          <h3 className="font-semibold">What it does not protect</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-ink-300">
            <li>Robinhood Chain itself and the token contracts you hold still use ECDSA. Stoq does not make them quantum-resistant.</li>
            <li>Assets outside your vault, and your Stoq recovery phrase if it is stolen.</li>
            <li>Bugs: the contracts have not been externally audited yet.</li>
          </ul>
          <Link href="/docs/#threat-model" className="mt-4 inline-block text-sm text-accent hover:underline">Read the full threat model →</Link>
        </div>
      </section>
    </div>
  );
}
