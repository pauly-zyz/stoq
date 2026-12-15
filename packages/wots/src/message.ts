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
