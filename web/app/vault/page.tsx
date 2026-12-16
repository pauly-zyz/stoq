'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { formatEther, formatUnits, getAddress, isAddress, parseEther, parseUnits, type Address } from 'viem';
import { erc20Abi, stoqVaultAbi } from '@stoq/abi';
import { decryptMnemonic, isLowOnKeys, LOW_KEYS_THRESHOLD, normalizeMnemonic, validateMnemonic, type KeySetContext } from '@stoq/wots';
import { Button, Card, Input, Mono, Notice, Progress, Stat } from '@/components/ui';
import { config, deployed, depositCaps, ZERO } from '@/lib/config';
import { publicClient } from '@/lib/wagmi';
import { store } from '@/lib/storage';
import { leafStatus, readVault, tokenInfo, type VaultState } from '@/lib/vault';
import { useWotsWorker } from '@/lib/useWorker';
import { cancelQueued, detectContext, executeQueued, queueStore, rotate, setDelay, withdraw, type QueuedRecord } from '@/lib/actions';
import { errMsg, explorerTx, sendEthAndWait, writeAndWait } from '@/lib/tx';

export default function VaultPage() {
  return (
    <Suspense fallback={null}>
      <VaultRouter />
    </Suspense>
  );
}

function VaultRouter() {
  const sp = useSearchParams();
  const a = sp.get('address');
  if (a && isAddress(a)) return <Dashboard vault={getAddress(a)} />;
  return <Picker />;
}

function Picker() {
  const router = useRouter();
  const [v, setV] = useState('');
  const [mine, setMine] = useState<{ address: string }[]>([]);
  useEffect(() => setMine(store.vaults().filter((x) => x.chainId === config.chain.id)), []);
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Open a vault</h1>
      {mine.length > 0 && (
        <Card title="Vaults on this device">
          <ul className="space-y-2">
            {mine.map((m) => (
              <li key={m.address}>
                <button className="w-full rounded-lg border border-ink-700 px-3 py-2 text-left hover:border-accent" onClick={() => router.push(`/vault/?address=${m.address}`)}>
                  <Mono className="text-ink-100">{m.address}</Mono>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="By address">
        <Input label="Vault address" placeholder="0x…" value={v} onChange={(e) => setV(e.target.value.trim())} />
        <Button className="mt-4" disabled={!isAddress(v)} onClick={() => router.push(`/vault/?address=${v}`)}>Open</Button>
      </Card>
    </div>
  );
}

function fmt(x: bigint | null, dec = 18, sym = '') {
  if (x === null) return '—';
  const s = formatUnits(x, dec);
  const [i, f = ''] = s.split('.');
  return `${i}${f ? '.' + f.slice(0, 6) : ''}${sym ? ' ' + sym : ''}`;
}

function Dashboard({ vault }: { vault: Address }) {
  const getWorker = useWotsWorker();
  const [state, setState] = useState<VaultState | null>(null);
  const [keys, setKeys] = useState<{ next: number | null; available: number } | null>(null);
  const [exists, setExists] = useState<boolean | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [ctx, setCtx] = useState<KeySetContext | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string; tx?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const code = await publicClient.getCode({ address: vault });
      if (!code || code === '0x') {
        setExists(false);
        setState({ root: '0x', pubSeed: '0x', nonce: 0n, keySetIndex: 0, delay: 0n, usedWords: [], eth: await publicClient.getBalance({ address: vault }), usdg: null });
        return;
      }
      setExists(true);
      const s = await readVault(vault);
      setState(s);
      setKeys(await leafStatus(vault, s));
      setLoadErr('');
    } catch (e) {
      setLoadErr(errMsg(e));
    }
  }, [vault]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function run(label: string, f: () => Promise<string>) {
    setBusy(true);
    setMsg(null);
    try {
      const tx = await f();
      setMsg({ tone: 'ok', text: `${label}: confirmed.`, tx });
    } catch (e) {
      setMsg({ tone: 'danger', text: `${label} failed: ${errMsg(e)}` });
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  if (!deployed) return <Notice tone="warn" title="Not available yet">Stoq contracts are not deployed on {config.chain.name}.</Notice>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Vault</h1>
          <Mono className="text-ink-100">{vault}</Mono>
        </div>
        {config.chain.blockExplorers && (
          <a className="text-sm text-accent hover:underline" target="_blank" rel="noreferrer" href={`${config.chain.blockExplorers.default.url}/address/${vault}`}>View on explorer ↗</a>
        )}
      </div>

      {loadErr && <Notice tone="danger">Could not read the vault: {loadErr}</Notice>}
      {exists === false && (
        <Notice tone="warn" title="This vault is not deployed yet">
          Funds sent to this address are safe and will be controlled by your keys once the vault is deployed (from the Create page, with the same phrase).
        </Notice>
      )}
      {msg && (
        <Notice tone={msg.tone}>
          {msg.text}{' '}
          {msg.tx && explorerTx(msg.tx) && <a className="underline" target="_blank" rel="noreferrer" href={explorerTx(msg.tx)!}>transaction ↗</a>}
        </Notice>
      )}

      {state && (
        <div className="grid gap-4 md:grid-cols-4">
          <Card><Stat label="ETH" value={fmt(state.eth)} /></Card>
          <Card><Stat label="USDG" value={config.usdg ? fmt(state.usdg, 6) : 'not configured'} /></Card>
          <Card>
            <Stat label="Unused keys" value={keys ? `${keys.available} / 1024` : '—'} sub={`key set #${state.keySetIndex} · nonce ${state.nonce}`} />
          </Card>
          <Card><Stat label="Withdrawal timelock" value={state.delay === 0n ? 'Off' : `${Number(state.delay) / 3600} h`} /></Card>
        </div>
      )}

      {keys && isLowOnKeys(keys.available) && (
        <Notice tone={keys.available < 5 ? 'danger' : 'warn'} title={`Only ${keys.available} one-time keys left`}>
          Rotate to a new key set now. Below {LOW_KEYS_THRESHOLD} keys you risk being locked out: rotating itself needs one key.
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <DepositCard vault={vault} state={state} onDone={refresh} />
        <UnlockCard vault={vault} state={state} ctx={ctx} setCtx={setCtx} getWorker={getWorker} />
        {ctx && state && exists && (
          <>
            <WithdrawCard vault={vault} state={state} busy={busy} onRun={(f) => run('Withdrawal', () => f(getWorker(), ctx))} />
            <SecurityCard
              state={state}
              busy={busy}
              onRotate={(onP) => run('Key rotation', async () => {
                const h = await rotate(getWorker(), vault, ctx, onP, state.delay > 0n);
                if (state.delay === 0n) setCtx({ ...ctx, setIndex: ctx.setIndex + 1 });
                return h;
              })}
              onDelay={(s) => run('Timelock change', () => setDelay(getWorker(), vault, ctx, s, state.delay))}
            />
            <QueueCard vault={vault} busy={busy} onRun={run} onCancel={(id) => run('Cancel', () => cancelQueued(getWorker(), vault, ctx, id))} />
          </>
        )}
      </div>
    </div>
  );
}

function DepositCard({ vault, state, onDone }: { vault: Address; state: VaultState | null; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [asset, setAsset] = useState<'ETH' | 'USDG'>('ETH');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const capStr = asset === 'ETH' ? depositCaps.ETH : depositCaps.USDG;
  const decimals = asset === 'ETH' ? 18 : 6;
  const capWei = capStr ? parseUnits(capStr, decimals) : null;
  const held = (asset === 'ETH' ? state?.eth : state?.usdg) ?? 0n;
  let parsed: bigint | null = null;
  try {
    parsed = amount ? parseUnits(amount, decimals) : null;
  } catch {
    parsed = null;
  }
  const overCap = capWei !== null && parsed !== null && held + parsed > capWei;
  async function deposit() {
    if (overCap) return;
    setBusy(true);
    setErr('');
    try {
      if (asset === 'ETH') await sendEthAndWait(vault, parsed!);
      else await writeAndWait({ address: config.usdg!, abi: erc20Abi as never, functionName: 'transfer', args: [vault, parsed!] });
      setAmount('');
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Deposit">
      <p className="mb-3 text-sm text-ink-300">Anyone can deposit. You can also send ETH or USDG to the vault address from any wallet or exchange. Do not send tokenized stocks or other tokens that restrict transfers — they could get stuck.</p>
      <div className="flex gap-2">
        <select value={asset} onChange={(e) => setAsset(e.target.value as 'ETH' | 'USDG')} className="rounded-lg border border-ink-600 bg-ink-950 px-3 text-sm">
          <option>ETH</option>
          {config.usdg && <option>USDG</option>}
        </select>
        <Input className="flex-1" placeholder="0.0" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Button onClick={() => void deposit()} disabled={busy || !amount || parsed === null || overCap}>{busy ? '…' : 'Deposit'}</Button>
      </div>
      {capStr && (
        <p className={`mt-2 text-xs ${overCap ? 'text-danger' : 'text-ink-400'}`}>
          Beta limit: this website lets a vault hold at most {capStr} {asset} while the contracts are unaudited.
          {overCap && ` This deposit would bring the vault to ${formatUnits(held + parsed!, decimals)} ${asset}.`}
        </p>
      )}
      {err && <div className="mt-3"><Notice tone="danger">{err}</Notice></div>}
    </Card>
  );
}

function UnlockCard({ vault, state, ctx, setCtx, getWorker }: {
  vault: Address; state: VaultState | null; ctx: KeySetContext | null; setCtx: (c: KeySetContext | null) => void; getWorker: () => import('@/lib/signer').WotsWorker;
}) {
  const enc = typeof window !== 'undefined' ? store.encryptedSeed(vault) : null;
  const [pw, setPw] = useState('');
  const [phrase, setPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState('');

  async function unlock(fromPhrase: string) {
    if (!state || state.root === '0x') return;
    setBusy(true);
    setErr('');
    try {
      const m = normalizeMnemonic(fromPhrase);
      if (!validateMnemonic(m)) throw new Error('This is not a valid 24-word phrase.');
      const c = await detectContext(m, state.pubSeed, state.keySetIndex);
      if (!c) throw new Error('This phrase does not control this vault.');
      const w = getWorker();
      await w.unlock(m);
      const cached = store.leaves(vault, c.setIndex) ?? undefined;
      const ks = await w.keygen(c, (d) => setProgress(d), cached);
      if (ks.root.toLowerCase() !== state.root.toLowerCase()) throw new Error('Key mismatch (corrupted cache?). Clear site data and retry.');
      store.setLeaves(vault, c.setIndex, ks.leaves);
      setCtx(c);
      setPhrase('');
      setPw('');
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function unlockEncrypted() {
    setBusy(true);
    try {
      const m = await decryptMnemonic(enc!, pw);
      await unlock(m);
    } catch {
      setErr('Wrong password.');
      setBusy(false);
    }
  }

  if (ctx) {
    return (
      <Card title="Signing keys" right={<Button variant="ghost" onClick={() => { void getWorker().lock(); setCtx(null); }}>Lock</Button>}>
        <Notice tone="ok">Unlocked in a background worker. Lock when you are done.</Notice>
      </Card>
    );
  }
  return (
    <Card title="Unlock to sign">
      {busy && progress > 0 && progress < 1024 && <div className="mb-3"><Progress value={progress} max={1024} /></div>}
      {enc && (
        <div className="mb-4 flex gap-2">
          <Input className="flex-1" type="password" placeholder="Password for the encrypted phrase on this device" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
          <Button disabled={busy || !pw} onClick={() => void unlockEncrypted()}>Unlock</Button>
        </div>
      )}
      <label className="block text-xs font-medium text-ink-300">Recovery phrase (24 words)</label>
      <textarea
        className="mt-1 h-24 w-full rounded-lg border border-ink-600 bg-ink-950 p-3 font-mono text-sm outline-none focus:border-accent"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        value={phrase}
        onChange={(e) => setPhrase(e.target.value)}
        data-testid="unlock-phrase"
      />
      <Button className="mt-3" disabled={busy || !phrase} onClick={() => void unlock(phrase)}>{busy ? 'Verifying…' : 'Unlock with phrase'}</Button>
      {err && <div className="mt-3"><Notice tone="danger">{err}</Notice></div>}
    </Card>
  );
}

function WithdrawCard({ vault, state, busy, onRun }: {
  vault: Address; state: VaultState; busy: boolean; onRun: (f: (w: import('@/lib/signer').WotsWorker, c: KeySetContext) => Promise<string>) => void;
}) {
  const [asset, setAsset] = useState<'ETH' | 'USDG' | 'OTHER'>('ETH');
  const [tokenAddr, setTokenAddr] = useState('');
  const [tokenMeta, setTokenMeta] = useState<{ symbol: string; decimals: number; balance: bigint } | null>(null);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [via, setVia] = useState<'wallet' | 'relayer'>('wallet');
  const [relayerInfo, setRelayerInfo] = useState<{ relayer: Address; minFees: Record<string, string> } | null>(null);

  useEffect(() => {
    if (asset === 'OTHER' && isAddress(tokenAddr)) tokenInfo(getAddress(tokenAddr), vault).then(setTokenMeta).catch(() => setTokenMeta(null));
  }, [asset, tokenAddr, vault]);
  useEffect(() => {
    if (via === 'relayer' && config.relayerUrl) fetch(`${config.relayerUrl}/info`).then((r) => (r.ok ? r.json() : null)).then((j) => setRelayerInfo(j && j.minFees ? j : null)).catch(() => setRelayerInfo(null));
  }, [via]);

  const token: Address | null = asset === 'ETH' ? ZERO : asset === 'USDG' ? config.usdg : isAddress(tokenAddr) ? getAddress(tokenAddr) : null;
  const decimals = asset === 'ETH' ? 18 : asset === 'USDG' ? 6 : tokenMeta?.decimals ?? 18;
  let parsed: bigint | null = null;
  try {
    parsed = amount ? parseUnits(amount, decimals) : null;
  } catch {
    parsed = null;
  }
  const relayerSupports = !!(relayerInfo && token && relayerInfo.minFees[token.toLowerCase()] !== undefined);
  const relayerFee = via === 'relayer' && relayerSupports ? BigInt(relayerInfo!.minFees[token!.toLowerCase()]!) : 0n;
  const relayerAddr = via === 'relayer' && relayerInfo ? relayerInfo.relayer : ZERO;
  // The vault pays amount + relayerFee. Check before signing: a signature that is never mined still burns a one-time key.
  const available: bigint | null = asset === 'ETH' ? state.eth : asset === 'USDG' ? state.usdg : tokenMeta?.balance ?? null;
  const overBalance = parsed !== null && available !== null && parsed + relayerFee > available;
  const maxAmount = available !== null && available > relayerFee ? available - relayerFee : 0n;
  const ready = token && isAddress(to) && parsed && parsed > 0n && !overBalance && (via === 'wallet' || relayerSupports);

  async function submit(w: import('@/lib/signer').WotsWorker, c: KeySetContext) {
    const queued = await publicClient.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'requiresQueue', args: [token!, parsed!, relayerFee] });
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
    return withdraw(w, vault, c, { token: token!, to: getAddress(to), amount: parsed!, relayer: relayerAddr, relayerFee, deadline }, queued ? 'wallet' : via, queued);
  }

  return (
    <Card title="Withdraw">
      <div className="space-y-3">
        <div className="flex gap-2">
          {(['ETH', ...(config.usdg ? ['USDG'] : []), 'OTHER'] as const).map((a) => (
            <Button key={a} variant={asset === a ? 'primary' : 'ghost'} onClick={() => setAsset(a as typeof asset)}>{a === 'OTHER' ? 'Other token' : a}</Button>
          ))}
        </div>
        {asset === 'OTHER' && (
          <Input label="Token address" value={tokenAddr} onChange={(e) => setTokenAddr(e.target.value.trim())} hint={tokenMeta ? `${tokenMeta.symbol} · balance ${fmt(tokenMeta.balance, tokenMeta.decimals)}` : undefined} />
        )}
        <Input label="Recipient" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} hint={to && !isAddress(to) ? 'Not a valid address (check for typos; mixed-case addresses must match their EIP-55 checksum).' : undefined} />
        <Input label="Amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} hint={available !== null ? `Available ${fmt(available, decimals)}${via === 'relayer' && relayerFee > 0n ? ' (relayer fee is paid on top of the amount)' : ''}` : undefined} />
        {available !== null && maxAmount > 0n && (
          <button type="button" className="text-xs text-accent underline" onClick={() => setAmount(formatUnits(maxAmount, decimals))}>Use max ({fmt(maxAmount, decimals)})</button>
        )}
        {overBalance && <p className="text-xs text-warn">Amount{relayerFee > 0n ? ' plus relayer fee' : ''} is more than the vault holds. Nothing has been signed.</p>}
        {config.relayerUrl && (
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={via === 'wallet'} onChange={() => setVia('wallet')} /> Pay gas with my wallet</label>
            <label className="flex items-center gap-2"><input type="radio" checked={via === 'relayer'} onChange={() => setVia('relayer')} /> Gasless via relayer</label>
          </div>
        )}
        {via === 'relayer' && !relayerInfo && <p className="text-xs text-warn">The relayer is not available right now. Pay gas with your wallet instead.</p>}
        {via === 'relayer' && relayerInfo && token && !relayerSupports && <p className="text-xs text-warn">The relayer does not accept this token. Pay gas with your wallet instead.</p>}
        {via === 'relayer' && relayerSupports && (
          <p className="text-xs text-ink-400">Relayer fee (signed by you, cannot be changed by the relayer): {fmt(relayerFee, decimals)} · relayer {relayerInfo.relayer}</p>
        )}
        <p className="text-xs text-ink-400">Protocol fee, if enabled, is at most 0.5% and is deducted from the amount. Your gas wallet cannot authorize this — only your one-time key can.</p>
        <Button disabled={!ready || busy} onClick={() => onRun(submit)}>{busy ? 'Working…' : 'Sign and withdraw'}</Button>
      </div>
    </Card>
  );
}

function SecurityCard({ state, busy, onRotate, onDelay }: { state: VaultState; busy: boolean; onRotate: (p: (d: number) => void) => void; onDelay: (s: bigint) => void }) {
  const [progress, setProgress] = useState(0);
  const [hours, setHours] = useState('');
  return (
    <Card title="Security">
      <div className="space-y-5">
        <div>
          <h3 className="text-sm font-semibold">Rotate key set</h3>
          <p className="mt-1 text-sm text-ink-300">Generates the next 1,024 keys from your phrase (key set #{state.keySetIndex + 1}) and switches the vault to them. Uses one key of the current set.</p>
          {progress > 0 && progress < 1024 && <div className="mt-2"><Progress value={progress} max={1024} /></div>}
          <Button className="mt-3" variant="ghost" disabled={busy} onClick={() => onRotate(setProgress)}>{state.delay > 0n ? 'Queue rotation' : 'Rotate now'}</Button>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Withdrawal timelock</h3>
          <p className="mt-1 text-sm text-ink-300">
            When on, withdrawals wait this long and can be cancelled — useful if your phrase is ever exposed. Increasing is instant; decreasing waits for the current delay. Max 720 h.
          </p>
          <div className="mt-3 flex gap-2">
            <Input className="flex-1" placeholder="hours (0 = off)" inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value.replace(/[^0-9]/g, ''))} />
            <Button variant="ghost" disabled={busy || hours === '' || Number(hours) > 720} onClick={() => onDelay(BigInt(Number(hours) * 3600))}>Set</Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function QueueCard({ vault, busy, onRun, onCancel }: { vault: Address; busy: boolean; onRun: (l: string, f: () => Promise<string>) => void; onCancel: (id: bigint) => void }) {
  const [items, setItems] = useState<QueuedRecord[]>([]);
  const [foreign, setForeign] = useState<{ id: string; executeAfter: number }[]>([]);
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));
  useEffect(() => {
    const load = async () => {
      const local = queueStore.list(vault);
      setItems(local);
      setNow(Math.floor(Date.now() / 1000));
      // Operations queued on-chain but not from this browser: possibly someone else holding the phrase.
      try {
        const count = await publicClient.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'pendingCount' });
        const known = new Set(local.map((r) => r.id));
        const out: { id: string; executeAfter: number }[] = [];
        for (let i = count > 50n ? count - 50n : 0n; i < count; i++) {
          if (known.has(i.toString())) continue;
          const [opHash, executeAfter] = await publicClient.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'pending', args: [i] });
          if (opHash !== '0x0000000000000000000000000000000000000000000000000000000000000000') out.push({ id: i.toString(), executeAfter: Number(executeAfter) });
        }
        setForeign(out);
      } catch {
        /* RPC hiccup: keep the previous list */
      }
    };
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [vault, busy]);
  if (items.length === 0 && foreign.length === 0) return null;
  return (
    <Card title="Queued operations">
      {foreign.length > 0 && (
        <div className="mb-4 rounded-lg border border-danger/60 bg-danger/10 p-3 text-sm">
          <div className="font-semibold text-danger">Operations not created in this browser</div>
          <p className="mt-1 text-ink-300">If you did not queue these yourself (for example from another device), someone else may know your phrase. Cancel them, then move your funds to a new vault with a new phrase. Rotating keys alone does not cancel queued operations.</p>
          <ul className="mt-2 space-y-2">
            {foreign.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2">
                <span>#{f.id} · {f.executeAfter > now ? `executable in ${Math.ceil((f.executeAfter - now) / 60)} min` : 'executable now'}</span>
                <Button variant="danger" disabled={busy} onClick={() => onCancel(BigInt(f.id))}>Cancel</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="space-y-3">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink-700 p-3 text-sm">
            <div>
              <div className="font-semibold">#{r.id} · {r.kind}</div>
              <div className="text-xs text-ink-400">{r.executeAfter > now ? `executable in ${Math.ceil((r.executeAfter - now) / 60)} min` : 'executable now'}</div>
            </div>
            <div className="flex gap-2">
              <Button variant="danger" disabled={busy} onClick={() => onCancel(BigInt(r.id))}>Cancel</Button>
              <Button disabled={busy || r.executeAfter > now} onClick={() => onRun('Execute', () => executeQueued(vault, r))}>Execute</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export { fmt, formatEther };
