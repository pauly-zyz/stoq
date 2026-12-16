import { config } from '@/lib/config';

function H({ id, children }: { id: string; children: React.ReactNode }) {
  return <h2 id={id} className="scroll-mt-24 pt-6 text-xl font-semibold tracking-tight">{children}</h2>;
}

const faq: [string, string][] = [
  [
    'Can I store tokenized stocks?',
    'Yes. Stoq supports the Robinhood stock tokens on Robinhood Chain (the official list from Robinhood, with every address checked on-chain against Robinhood\'s token contract). Their transfer rules have no allowlist, so a vault can hold them. But Robinhood, as issuer, can pause transfers, block an address (including a vault) and burn tokens from any address. Your Stoq keys protect against someone else taking your stocks; they cannot override the issuer. Before every stock withdrawal the website checks for a pause or block so a one-time key is not wasted.',
  ],
  ['Is Robinhood Chain quantum-resistant now?', 'No. Robinhood Chain and the token contracts on it still use ECDSA signatures. Stoq only changes who can move funds out of your vault: a hash-based one-time signature instead of an ordinary wallet key.'],
  ['What happens if my regular wallet is hacked?', 'Funds inside your vault stay put. The wallet only pays gas; the vault ignores who sends the transaction and checks your WOTS+ signature instead.'],
  ['What happens if I lose my 24-word Stoq phrase?', 'Nobody can recover it — not us, not Robinhood. Funds in the vault become inaccessible. Write it on paper and keep it somewhere safe.'],
  ['What happens if someone steals my Stoq phrase?', 'They can withdraw. If you enabled the withdrawal timelock, you have that much time to cancel their withdrawal from any device with your phrase, but they can also cancel yours. Treat the phrase like the key to a safe.'],
  ['Why do keys run out?', 'Each one-time key can sign only once; signing twice would leak it. A key set has 1,024 keys. Before it runs out, the app rotates you to a fresh set derived from the same phrase. You get a warning below 50.'],
  ['Can the Stoq team freeze or take my funds?', 'No. The vault has no owner, no admin function and cannot be upgraded. The team can only adjust the protocol fee, capped at 0.5% in code, and every change waits 7 days so you can leave first.'],
  ['Why is a withdrawal transaction so large?', 'A WOTS+ signature with its Merkle proof is about 2.5 KB. That is the price of not relying on elliptic-curve cryptography. Verification costs roughly 80–90k gas.'],
  ['Can I use a relayer if I have no ETH for gas?', 'Yes, if one is configured. You sign the relayer’s address and fee into your withdrawal, so the relayer cannot change either.'],
];

export default function Docs() {
  return (
    <article className="mx-auto max-w-3xl space-y-4 text-[15px] leading-relaxed text-ink-300 [&_strong]:text-ink-100">
      <h1 className="text-3xl font-semibold tracking-tight text-ink-100">How Stoq works</h1>
      <p>
        Stoq gives you a personal vault — a small smart contract that only you control. You put ETH, USDG or Robinhood stock tokens in it. To take anything out, you
        need a signature made with a <strong>post-quantum one-time key</strong> derived from a 24-word phrase that never leaves your browser.
      </p>

      <H id="how">In plain language</H>
      <ol className="list-decimal space-y-2 pl-5">
        <li><strong>You create a new phrase.</strong> It is separate from your wallet&apos;s phrase, so losing one does not expose the other.</li>
        <li><strong>Your browser turns it into 1,024 one-time keys</strong> (WOTS+, a hash-based signature scheme) and squeezes them into one short fingerprint, the Merkle root. Only the fingerprint is stored on-chain.</li>
        <li><strong>To withdraw</strong>, your browser signs exactly what you want — token, recipient, amount, deadline — with one unused key. The vault checks the signature, marks that key as used and sends the funds.</li>
        <li><strong>Anyone can deposit</strong>, because receiving funds carries no risk.</li>
      </ol>
      <p>
        Signatures are bound to a specific action, vault, chain and counter (nonce), so a signature can never be replayed elsewhere or reused.
        The exact byte-level rules are public in <code className="font-mono text-ink-100">SPEC.md</code> in the repository.
      </p>

      <H id="threat-model">Threat model</H>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-accent/30 bg-accent/5 p-4">
          <h3 className="mb-2 font-semibold text-ink-100">Protected</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Vault funds if your ordinary (ECDSA) wallet key is stolen, or broken by a future quantum computer.</li>
            <li>Replay of signatures to another vault, chain or action.</li>
            <li>Reuse of a one-time key (enforced on-chain).</li>
            <li>Relayers changing your recipient, amount or fee.</li>
            <li>The Stoq team: no admin access to funds, no upgrades.</li>
          </ul>
        </div>
        <div className="rounded-lg border border-danger/40 bg-danger/5 p-4">
          <h3 className="mb-2 font-semibold text-ink-100">Not protected</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Robinhood Chain itself, its sequencer and bridges — they use ECDSA.</li>
            <li>The token contracts (USDG, Robinhood stock tokens and any other token you deposit): their issuers can pause, freeze, burn or upgrade them according to their own rules.</li>
            <li>Theft of your Stoq phrase, malware on your device, or a malicious browser extension.</li>
            <li>Smart-contract bugs. The code has not been externally audited yet, and vaults cannot be upgraded or paused: a bug cannot be patched by anyone.</li>
            <li>Assets that are not in your vault.</li>
          </ul>
        </div>
      </div>

      <H id="registry">Emergency migration registry</H>
      <p>
        For tokens you have not moved into a vault yet, you can register a commitment to a post-quantum key today and approve tokens to the registry.
        If a multisig declares an emergency (for example, ECDSA is publicly broken), then after a 2-day delay only the holder of the committed post-quantum key can
        move those approved tokens — and only into a Stoq vault. <strong>Honest limits:</strong> the multisig decides when the emergency starts; registration closes
        as soon as it is scheduled; and an attacker who has already broken your ECDSA key can still move your tokens directly with that key, so this is a race,
        not a guarantee.
      </p>

      <H id="fees">Fees and $STOQ</H>
      <p>
        The protocol fee on withdrawals is capped at 0.5% in the contract code; changes take effect only after a 7-day public delay. Staking $STOQ for a vault gives a
        fee discount (10% / 25% / 50% at 1k / 10k / 100k STOQ) and a share of protocol fees. $STOQ has a fixed supply with no mint function and no transfer tax.
      </p>

      <H id="network">Network data and sources</H>
      <p>This deployment uses <strong>{config.chain.name}</strong>, chain ID <strong>{config.chain.id}</strong>.</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>RPC: <code className="font-mono">{config.chain.rpcUrls.default.http[0]}</code></li>
        {config.chain.blockExplorers && <li>Explorer: <a className="text-accent underline" href={config.chain.blockExplorers.default.url} target="_blank" rel="noreferrer">{config.chain.blockExplorers.default.url}</a></li>}
        {config.preset.sources.map((s) => (
          <li key={s.url}>Source: <a className="text-accent underline" href={s.url} target="_blank" rel="noreferrer">{s.label}</a></li>
        ))}
      </ul>
      <p className="text-sm">{config.preset.note} Always check the chain ID in your wallet before signing.</p>

      <H id="faq">FAQ</H>
      <div className="space-y-3">
        {faq.map(([q, a]) => (
          <details key={q} className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <summary className="cursor-pointer font-semibold text-ink-100">{q}</summary>
            <p className="mt-2 text-sm">{a}</p>
          </details>
        ))}
      </div>
    </article>
  );
}
