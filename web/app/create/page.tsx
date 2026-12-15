'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { Address, Hex } from 'viem';
import { stoqVaultFactoryAbi } from '@stoq/abi';
import { encryptMnemonic, generateMnemonic, MIN_PBKDF2_ITERATIONS } from '@stoq/wots';
import { Button, Card, Input, Mono, Notice, Progress } from '@/components/ui';
import { config, deployed } from '@/lib/config';
import { useWotsWorker } from '@/lib/useWorker';
import { publicClient } from '@/lib/wagmi';
import { store } from '@/lib/storage';
import { errMsg, explorerTx, writeAndWait } from '@/lib/tx';

type Step = 'intro' | 'show' | 'confirm' | 'protect' | 'keygen' | 'deploy' | 'done';

function pickPositions(n: number): number[] {
  const out = new Set<number>();
  const r = new Uint32Array(16);
  crypto.getRandomValues(r);
  for (const x of r) {
    out.add(x % 24);
    if (out.size === n) break;
  }
  return [...out].sort((a, b) => a - b);
}

export default function CreateVault() {
  const worker = useWotsWorker();
  const [step, setStep] = useState<Step>('intro');
  const [ack, setAck] = useState(false);
  const [mnemonic, setMnemonic] = useState('');
  const words = useMemo(() => (mnemonic ? mnemonic.split(' ') : []), [mnemonic]);
  const [positions, setPositions] = useState<number[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [confirmError, setConfirmError] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [progress, setProgress] = useState(0);
  const [keys, setKeys] = useState<{ root: Hex; pubSeed: Hex; leaves: Hex[] } | null>(null);
  const [vault, setVault] = useState<Address | null>(null);
  const [vaultIndex, setVaultIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [txHash, setTxHash] = useState<string | null>(null);

  const ctx = { chainId: BigInt(config.chain.id), vaultIndex, setIndex: 0 };

  function generate() {
    setMnemonic(generateMnemonic());
    setStep('show');
  }

  function toConfirm() {
    setPositions(pickPositions(4));
    setAnswers({});
    setStep('confirm');
  }

  function checkConfirm() {
    const ok = positions.every((p) => (answers[p] ?? '').trim().toLowerCase() === words[p]);
    if (!ok) {
      setConfirmError('One or more words do not match. Check your written copy.');
      return;
    }
    setConfirmError('');
    setStep('protect');
  }

  async function runKeygen() {
    setBusy(true);
    setError('');
    setStep('keygen');
    try {
      const w = worker();
      await w.unlock(mnemonic);
      const ks = await w.keygen(ctx, (d) => setProgress(d));
      setKeys({ root: ks.root, pubSeed: ks.pubSeed, leaves: ks.leaves });
      if (deployed) {
        const predicted = await publicClient.readContract({ address: config.factory!, abi: stoqVaultFactoryAbi, functionName: 'predictVault', args: [ks.root, ks.pubSeed] });
        setVault(predicted);
        store.setLeaves(predicted, 0, ks.leaves);
        store.addVault({ address: predicted, chainId: config.chain.id, vaultIndex });
        if (pw) store.setEncryptedSeed(predicted, await encryptMnemonic(mnemonic, pw));
      }
      // the UI thread no longer needs the phrase
      setMnemonic('');
      setStep('deploy');
    } catch (e) {
      setError(errMsg(e));
      setStep('protect');
    } finally {
      setBusy(false);
    }
  }

  async function deploy() {
    if (!keys || !config.factory) return;
    setBusy(true);
    setError('');
    try {
      const code = await publicClient.getCode({ address: vault! });
      if (!code || code === '0x') {
        const h = await writeAndWait({ address: config.factory, abi: stoqVaultFactoryAbi, functionName: 'createVault', args: [keys.root, keys.pubSeed] });
        setTxHash(h);
      }
      setStep('done');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Create a vault</h1>
        <p className="mt-1 text-sm text-ink-300">Everything below runs in your browser. Nothing secret is sent anywhere.</p>
      </div>

      <ol className="flex flex-wrap gap-2 text-xs text-ink-400">
        {(['intro', 'show', 'confirm', 'protect', 'keygen', 'deploy', 'done'] as Step[]).map((s, i) => (
          <li key={s} className={`rounded border px-2 py-1 ${s === step ? 'border-accent text-accent' : 'border-ink-700'}`}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      {step === 'intro' && (
        <Card title="Before you start">
          <ul className="list-disc space-y-2 pl-5 text-sm text-ink-300">
            <li>You will get a <strong className="text-ink-100">new 24-word recovery phrase</strong>. It is separate from your wallet&apos;s seed phrase — do not reuse either one.</li>
            <li>This phrase is the <strong className="text-ink-100">only</strong> way to move funds out of your vault. Stoq cannot recover it.</li>
            <li>Write it on paper. Do not screenshot it, paste it into chats, or store it in cloud notes.</li>
          </ul>
          <label className="mt-5 flex items-start gap-3 text-sm">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1 accent-[var(--color-accent)]" />
            <span>I understand that losing this phrase means losing access to my vault.</span>
          </label>
          <Input
            className="mt-4"
            label="Vault number (advanced)"
            type="number"
            min={0}
            value={vaultIndex}
            onChange={(e) => setVaultIndex(Math.max(0, Math.min(1000, Number(e.target.value) || 0)))}
            hint="Leave 0 unless you already have a vault from this same phrase."
          />
          <Button className="mt-5" disabled={!ack} onClick={generate}>Generate recovery phrase</Button>
        </Card>
      )}

      {step === 'show' && (
        <Card title="Your recovery phrase">
          <Notice tone="warn" title="Write these 24 words down, in order.">Anyone who sees them can empty your vault.</Notice>
          <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="mnemonic">
            {words.map((w, i) => (
              <li key={i} className="flex items-center gap-2 rounded-md border border-ink-700 bg-ink-950 px-3 py-2 font-mono text-sm select-text">
                <span className="w-5 text-right text-xs text-ink-400">{i + 1}</span>
                <span>{w}</span>
              </li>
            ))}
          </ol>
          <Button className="mt-5" onClick={toConfirm}>I have written it down</Button>
        </Card>
      )}

      {step === 'confirm' && (
        <Card title="Confirm your phrase">
          <p className="mb-4 text-sm text-ink-300">Enter the requested words from your written copy.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {positions.map((p) => (
              <Input
                key={p}
                label={`Word #${p + 1}`}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                value={answers[p] ?? ''}
                onChange={(e) => setAnswers({ ...answers, [p]: e.target.value })}
                data-testid={`confirm-${p}`}
              />
            ))}
          </div>
          {confirmError && <div className="mt-3"><Notice tone="danger">{confirmError}</Notice></div>}
          <div className="mt-5 flex gap-3">
            <Button variant="ghost" onClick={() => setStep('show')}>Show phrase again</Button>
            <Button onClick={checkConfirm}>Confirm</Button>
          </div>
        </Card>
      )}

      {step === 'protect' && (
        <Card title="Optional: encrypted copy on this device">
          <p className="text-sm text-ink-300">
            You can keep an encrypted copy in this browser so you do not have to type the phrase for every withdrawal. It is encrypted with
            AES-256-GCM using a key derived from your password (PBKDF2, {MIN_PBKDF2_ITERATIONS.toLocaleString()} iterations). Skip this to keep nothing on this device.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Input label="Password (min. 12 characters)" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <Input label="Repeat password" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          </div>
          {error && <div className="mt-3"><Notice tone="danger">{error}</Notice></div>}
          <div className="mt-5 flex gap-3">
            <Button variant="ghost" onClick={() => { setPw(''); setPw2(''); void runKeygen(); }} disabled={busy}>Skip</Button>
            <Button onClick={() => void runKeygen()} disabled={busy || pw.length < 12 || pw !== pw2}>Encrypt and continue</Button>
          </div>
        </Card>
      )}

      {step === 'keygen' && (
        <Card title="Generating 1,024 one-time keys">
          <p className="mb-4 text-sm text-ink-300">This runs in a background worker and usually takes a few seconds.</p>
          <Progress value={progress} max={1024} />
        </Card>
      )}

      {(step === 'deploy' || step === 'done') && keys && (
        <Card title={step === 'done' ? 'Your vault is ready' : 'Deploy your vault'}>
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs text-ink-400">Merkle root</dt><dd><Mono>{keys.root}</Mono></dd></div>
            <div><dt className="text-xs text-ink-400">Public seed</dt><dd><Mono>{keys.pubSeed}</Mono></dd></div>
            {vault && <div><dt className="text-xs text-ink-400">Vault address (known before deployment)</dt><dd><Mono className="text-ink-100" >{vault}</Mono></dd></div>}
          </dl>
          {!deployed && (
            <div className="mt-4">
              <Notice tone="warn" title="Contracts not deployed yet">
                Your keys were generated and verified locally. Once Stoq is deployed on {config.chain.name}, open this page again with the same phrase to deploy your vault.
              </Notice>
            </div>
          )}
          {deployed && step === 'deploy' && (
            <>
              <p className="mt-4 text-sm text-ink-300">
                Deploying costs a small gas fee paid by your connected wallet. That wallet only pays gas — it has no control over the vault.
                You can also deposit to the address above first and deploy later.
              </p>
              {error && <div className="mt-3"><Notice tone="danger">{error}</Notice></div>}
              <Button className="mt-4" onClick={() => void deploy()} disabled={busy}>{busy ? 'Deploying…' : 'Deploy vault'}</Button>
            </>
          )}
          {step === 'done' && vault && (
            <div className="mt-4 space-y-3">
              {txHash && explorerTx(txHash) && <a className="text-sm text-accent underline" href={explorerTx(txHash)!} target="_blank" rel="noreferrer">View transaction</a>}
              <Link href={`/vault/?address=${vault}`} className="inline-block rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-ink-950">Open dashboard</Link>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
