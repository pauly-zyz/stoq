import { type Address, type Hex, type PublicClient, type WalletClient, type Account, type Chain, getAddress, isAddress, isHex, BaseError, ContractFunctionRevertedError } from 'viem';
import { stoqVaultAbi, stoqVaultFactoryAbi } from '@stoq/abi';
import { buildWithdrawMessage, SIG_BYTES, verify, ZERO_ADDRESS } from '@stoq/wots';

export interface RelayerDeps {
  publicClient: PublicClient;
  walletClient: WalletClient<any, Chain, Account>;
  factory: Address;
  chainId: bigint;
  /** token (lowercase) -> minimum relayer fee */
  minFees: Map<string, bigint>;
}

export interface WithdrawRequest {
  vault: Address;
  token: Address;
  to: Address;
  amount: string;
  relayer: Address;
  relayerFee: string;
  deadline: string;
  signature: Hex;
}

export class RelayError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

function parseUint(x: unknown, name: string): bigint {
  if (typeof x !== 'string' || !/^\d{1,78}$/.test(x)) throw new RelayError(400, `${name}: expected decimal string`);
  const v = BigInt(x);
  if (v >= 1n << 256n) throw new RelayError(400, `${name}: out of range`);
  return v;
}

function parseAddr(x: unknown, name: string): Address {
  if (typeof x !== 'string' || !isAddress(x)) throw new RelayError(400, `${name}: invalid address`);
  return getAddress(x);
}

export function parseWithdraw(body: unknown): WithdrawRequest & { _amount: bigint; _fee: bigint; _deadline: bigint } {
  if (typeof body !== 'object' || body === null) throw new RelayError(400, 'invalid body');
  const b = body as Record<string, unknown>;
  const signature = b.signature;
  if (typeof signature !== 'string' || !isHex(signature) || (signature.length - 2) / 2 !== SIG_BYTES) {
    throw new RelayError(400, `signature: expected ${SIG_BYTES} bytes hex`);
  }
  return {
    vault: parseAddr(b.vault, 'vault'),
    token: parseAddr(b.token, 'token'),
    to: parseAddr(b.to, 'to'),
    relayer: parseAddr(b.relayer, 'relayer'),
    amount: String(b.amount),
    relayerFee: String(b.relayerFee),
    deadline: String(b.deadline),
    signature,
    _amount: parseUint(b.amount, 'amount'),
    _fee: parseUint(b.relayerFee, 'relayerFee'),
    _deadline: parseUint(b.deadline, 'deadline'),
  };
}

/**
 * Validate (cheap checks, local WOTS+ verification, on-chain simulation) and only
 * then broadcast. A request that would revert never costs the relayer gas.
 */
export async function relayWithdraw(deps: RelayerDeps, body: unknown): Promise<{ hash: Hex }> {
  const r = parseWithdraw(body);
  const me = deps.walletClient.account.address;

  // 1. The fee and the relayer address are signed by the user; we only relay what pays us.
  if (r.relayer !== me) throw new RelayError(400, `relayer must be ${me}`);
  const min = deps.minFees.get(r.token.toLowerCase());
  if (min === undefined) throw new RelayError(400, 'token not supported by this relayer');
  if (r._fee < min) throw new RelayError(400, `relayerFee below minimum ${min}`);
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (r._deadline < now + 30n) throw new RelayError(400, 'deadline too close or passed');

  // 2. Only vaults deployed by our factory.
  const isVault = await deps.publicClient.readContract({ address: deps.factory, abi: stoqVaultFactoryAbi, functionName: 'isVault', args: [r.vault] });
  if (!isVault) throw new RelayError(400, 'not a Stoq vault');

  // 3. Local signature check against current on-chain state (cheap, avoids RPC simulation spam).
  const [root, pubSeed, nonce] = await Promise.all([
    deps.publicClient.readContract({ address: r.vault, abi: stoqVaultAbi, functionName: 'root' }),
    deps.publicClient.readContract({ address: r.vault, abi: stoqVaultAbi, functionName: 'pubSeed' }),
    deps.publicClient.readContract({ address: r.vault, abi: stoqVaultAbi, functionName: 'nonce' }),
  ]);
  const message = buildWithdrawMessage(
    { chainId: deps.chainId, vault: r.vault, nonce },
    { token: r.token, to: r.to, amount: r._amount, relayer: r.relayer, relayerFee: r._fee, deadline: r._deadline },
  );
  if (!verify({ root, pubSeed }, message, r.signature)) throw new RelayError(400, 'invalid signature (or stale nonce)');

  // 4. Simulate with our own account; refuse anything that would revert.
  let request;
  try {
    ({ request } = await deps.publicClient.simulateContract({
      account: deps.walletClient.account,
      address: r.vault,
      abi: stoqVaultAbi,
      functionName: 'withdraw',
      args: [r.token, r.to, r._amount, r.relayer, r._fee, r._deadline, r.signature],
    }));
  } catch (e) {
    let reason = 'simulation failed';
    if (e instanceof BaseError) {
      const rev = e.walk((x) => x instanceof ContractFunctionRevertedError);
      if (rev instanceof ContractFunctionRevertedError) reason = `would revert: ${rev.data?.errorName ?? rev.reason ?? 'unknown'}`;
    }
    throw new RelayError(422, reason);
  }

  // 5. Broadcast.
  const hash = await deps.walletClient.writeContract(request);
  return { hash };
}

export { ZERO_ADDRESS };
