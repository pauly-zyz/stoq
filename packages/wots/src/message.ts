/** Signed message construction, SPEC.md §8. Byte-identical to Solidity abi.encode. */
import { keccak256 } from './hash.js';
import { addressWord, type BytesLike, concat, toBytes, u256, utf8 } from './bytes.js';

export type Address = `0x${string}`;

/** DOMAIN_TAG(NAME) = keccak256("STOQ/v1/" + NAME) */
export function domainTag(name: string): Uint8Array {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error(`invalid action name: ${name}`);
  return keccak256(utf8(`STOQ/v1/${name}`));
}

export const DOMAIN = {
  WITHDRAW: domainTag('WITHDRAW'),
  ROTATE: domainTag('ROTATE'),
  QUEUE: domainTag('QUEUE'),
  CANCEL: domainTag('CANCEL'),
  SET_DELAY: domainTag('SET_DELAY'),
  SET_THRESHOLD: domainTag('SET_THRESHOLD'),
  MIGRATE: domainTag('MIGRATE'),
} as const;
export type Action = keyof typeof DOMAIN;

export interface MessageFields {
  domainTag: BytesLike;
  chainId: bigint | number;
  vault: Address;
  nonce: bigint | number;
  payload: BytesLike;
}

/** abi.encode(bytes32, uint256, address, uint256, bytes32) — 160 bytes. */
export function encodeMessagePreimage(f: MessageFields): Uint8Array {
  return concat(
    toBytes(f.domainTag, 32, 'domainTag'),
    u256(f.chainId),
    addressWord(f.vault),
    u256(f.nonce),
    toBytes(f.payload, 32, 'payload'),
  );
}

/** message = keccak256(abi.encode(DOMAIN_TAG, chainId, vault, nonce, payload)) */
export function buildMessage(f: MessageFields): Uint8Array {
  return keccak256(encodeMessagePreimage(f));
}

export interface WithdrawParams {
  /** ERC-20 address, or the zero address for native ETH */
  token: Address;
  to: Address;
  amount: bigint;
  /** zero address = no relayer (then relayerFee must be 0) */
  relayer: Address;
  relayerFee: bigint;
  /** unix seconds */
  deadline: bigint;
}

export const ZERO_ADDRESS: Address = '0x0000000000000000000000000000000000000000';

/** keccak256(abi.encode(address token, address to, uint256 amount, address relayer, uint256 relayerFee, uint256 deadline)) */
export function withdrawPayload(p: WithdrawParams): Uint8Array {
  if (p.relayer.toLowerCase() === ZERO_ADDRESS && p.relayerFee !== 0n) {
    throw new Error('relayerFee must be 0 when relayer is the zero address');
  }
  return keccak256(
    concat(addressWord(p.token), addressWord(p.to), u256(p.amount), addressWord(p.relayer), u256(p.relayerFee), u256(p.deadline)),
  );
}

export interface RotateParams {
  newRoot: BytesLike;
  newPubSeed: BytesLike;
}

/** keccak256(abi.encode(bytes32 newRoot, bytes32 newPubSeed)) */
export function rotatePayload(p: RotateParams): Uint8Array {
  return keccak256(concat(toBytes(p.newRoot, 32, 'newRoot'), toBytes(p.newPubSeed, 32, 'newPubSeed')));
}

export function buildWithdrawMessage(ctx: { chainId: bigint | number; vault: Address; nonce: bigint | number }, p: WithdrawParams): Uint8Array {
  return buildMessage({ ...ctx, domainTag: DOMAIN.WITHDRAW, payload: withdrawPayload(p) });
}

export function buildRotateMessage(ctx: { chainId: bigint | number; vault: Address; nonce: bigint | number }, p: RotateParams): Uint8Array {
  return buildMessage({ ...ctx, domainTag: DOMAIN.ROTATE, payload: rotatePayload(p) });
}

// ---------------------------------------------------------------- SPEC Appendix A

export const MAX_DELAY_SECONDS = 30n * 24n * 3600n;

/** keccak256(abi.encode(uint256 newDelay)) */
export function setDelayPayload(newDelay: bigint): Uint8Array {
  if (newDelay < 0n || newDelay > MAX_DELAY_SECONDS) throw new Error('delay out of range');
  return keccak256(u256(newDelay));
}

/** keccak256(abi.encode(address token, uint256 newThreshold)) */
export function setThresholdPayload(token: Address, newThreshold: bigint): Uint8Array {
  return keccak256(concat(addressWord(token), u256(newThreshold)));
}

/** keccak256(abi.encode(uint256 queueId)) */
export function cancelPayload(queueId: bigint): Uint8Array {
  return keccak256(u256(queueId));
}

export type QueueableAction = 'WITHDRAW' | 'ROTATE' | 'SET_DELAY' | 'SET_THRESHOLD';

/** keccak256(abi.encode(bytes32 innerTag, bytes32 innerPayload)) */
export function queuePayload(inner: QueueableAction, innerPayload: BytesLike): Uint8Array {
  return keccak256(concat(DOMAIN[inner], toBytes(innerPayload, 32, 'innerPayload')));
}

export interface MigrateParams {
  account: Address;
  token: Address;
  amount: bigint;
  destinationVault: Address;
  deadline: bigint;
}

/** keccak256(abi.encode(address account, address token, uint256 amount, address destinationVault, uint256 deadline)) */
export function migratePayload(p: MigrateParams): Uint8Array {
  return keccak256(concat(addressWord(p.account), addressWord(p.token), u256(p.amount), addressWord(p.destinationVault), u256(p.deadline)));
}

/** keccak256(abi.encode(bytes32 root, bytes32 pubSeed)) */
export function registryCommitment(root: BytesLike, pubSeed: BytesLike): Uint8Array {
  return keccak256(concat(toBytes(root, 32, 'root'), toBytes(pubSeed, 32, 'pubSeed')));
}

/** vaultIndex reserved for the emergency-registry key set (SPEC A.5). */
export const REGISTRY_VAULT_INDEX = 0xffffffff;

/** Protocol fee deducted from `amount` (SPEC A.3). */
export function protocolFee(amount: bigint, feeBps: bigint): bigint {
  const bps = feeBps > 50n ? 50n : feeBps;
  return (amount * bps) / 10000n;
}
