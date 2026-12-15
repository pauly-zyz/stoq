# STOQ cryptographic specification — v1

Status: **frozen reference** for all stages. Approved by the project owner on 2026-12-15. Any change to a byte in this
document changes vault addresses, roots or signatures and can lock funds.
Changes require explicit approval and a new version tag (`STOQ/v2/...`).

Adding a *new* domain tag (§8.1) or a *new* payload layout for a *new* action
does not change any existing byte and is allowed by appending to this file.

Reference implementation: `packages/wots` (TypeScript).
Independent re-implementation used to check fixtures: `packages/wots/scripts/check_fixture.py`.
Cross-implementation vectors: `contracts/test/fixtures/wots_vectors.json`.

---

## 1. Notation

| Symbol | Meaning |
|---|---|
| `H(x)` | Keccak-256 as used by Ethereum (original Keccak padding `0x01`, **not** NIST SHA3-256). Output 32 bytes. |
| `a ‖ b` | Byte concatenation. |
| `u32(x)` | `x` as 4 bytes, big-endian, unsigned. |
| `u256(x)` | `x` as 32 bytes, big-endian, unsigned. |
| `addr(x)` | 20-byte Ethereum address. |
| `utf8(s)` | UTF-8 bytes of string `s` (no length prefix, no terminator). |
| `x[i]` | Byte `i` of `x`, 0 = first (most significant) byte. |

All indices (leaf, chain, step, level, node) are unsigned integers that fit in
32 bits.

## 2. Parameters

| Name | Value | Notes |
|---|---|---|
| `n` | 32 | hash output / secret / chain element size in bytes |
| `w` | 16 | Winternitz parameter |
| `log_w` | 4 | bits per digit |
| `len1` | 64 | `8n / log_w` message digits |
| `len2` | 3 | checksum digits: `floor(log2(len1·(w−1)) / log_w) + 1` = `floor(log2(960)/4)+1` = 3 |
| `len` | 67 | total chains |
| `h` | 10 | Merkle tree height |
| `NUM_LEAVES` | 1024 | one-time keys per key set (`2^h`) |
| `SIG_BYTES` | 2468 | packed signature size, see §9 |

## 3. Tweak word (address) `T`

Every hash call except the seed derivation (§10) is *tweaked* with a 32-byte
word `T(type, a, b, c)`:

```
T(type, a, b, c) = 0x00 × 16 ‖ u32(type) ‖ u32(a) ‖ u32(b) ‖ u32(c)
```

i.e. as a `uint256`: `T = (type << 96) | (a << 64) | (b << 32) | c`.

Byte layout:

| bytes | content |
|---|---|
| 0–15 | zero |
| 16–19 | `type` (u32 BE) |
| 20–23 | `a` (u32 BE) |
| 24–27 | `b` (u32 BE) |
| 28–31 | `c` (u32 BE) |

| type | name | a | b | c | used on-chain |
|---|---|---|---|---|---|
| 0 | `CHAIN` | leafIndex | chainIndex (0..66) | step (0..14) | yes |
| 1 | `LEAF` | leafIndex | 0 | 0 | yes |
| 2 | `TREE` | level (1..10) | nodeIndex at that level | 0 | yes |
| 3 | `SK_PRF` | leafIndex | chainIndex | 0 | no (client only) |

Because `pubSeed` is unique per (chain, vault, key set) (§10) and `T` is unique
per position, no hash output can be reused at a different position, in a
different key set or in a different vault.

## 4. Tweakable hash functions

```
F(pubSeed, T, x)              = H(pubSeed ‖ T ‖ x)                         // 96 bytes in
LEAF(pubSeed, i, pk_0..pk_66) = H(pubSeed ‖ T(1,i,0,0) ‖ pk_0 ‖ … ‖ pk_66)  // 2208 bytes in
NODE(pubSeed, lvl, k, L, R)   = H(pubSeed ‖ T(2,lvl,k,0) ‖ L ‖ R)          // 128 bytes in
PRF(skSeed, pubSeed, i, j)    = H(skSeed ‖ pubSeed ‖ T(3,i,j,0))            // 96 bytes in
```

## 5. Message → base-w digits (with checksum)

Input: 32-byte message digest `m` (§8.2).

1. **Message digits** (base-w, big-endian nibble order). For `k = 0..31`:
   ```
   d[2k]   = m[k] >> 4        // high nibble first
   d[2k+1] = m[k] & 0x0f
   ```
2. **Checksum**: `csum = Σ_{i=0..63} (15 − d[i])`, range `0..960` (fits in 12 bits).
3. **Checksum digits** (big-endian, 3 nibbles):
   ```
   d[64] = (csum >> 8) & 0x0f
   d[65] = (csum >> 4) & 0x0f
   d[66] =  csum       & 0x0f
   ```
   This is identical to RFC 8391's `base_w(toByte(csum << 4, 2), 3)`.

Examples (in the fixture): `m = 0x00…00` → `d[0..63]=0`, `csum=960=0x3C0` → `d[64..66] = 3,12,0`.
`m = 0xff…ff` → `d[0..63]=15`, `csum=0` → `d[64..66] = 0,0,0`.

## 6. WOTS+ one-time key `i` (leafIndex `i`)

Chaining function, starting from position `s` and applying `t` steps:

```
chain(x, s, t; i, j):
    for k = s .. s+t−1:
        x = F(pubSeed, T(0, i, j, k), x)
    return x
```

The step field `k` is the position the value is **moved from** (0..14).

- Secret element: `sk_{i,j} = PRF(skSeed, pubSeed, i, j)` for `j = 0..66`.
- Public element: `pk_{i,j} = chain(sk_{i,j}, 0, 15; i, j)`.
- Leaf: `leaf_i = LEAF(pubSeed, i, pk_{i,0}, …, pk_{i,66})`.
- Sign `m`: `σ_j = chain(sk_{i,j}, 0, d[j]; i, j)` for `j = 0..66`.
- Verify: `pk'_j = chain(σ_j, d[j], 15 − d[j]; i, j)`, then `leaf' = LEAF(pubSeed, i, pk'_0..pk'_66)`
  and check `leaf'` against the Merkle root (§7).

**One-time rule.** A leaf `i` must never sign two different messages. A leaf
counts as *burned* as soon as any signature for it leaves the signer (sent to
a relayer, broadcast, or included in a reverted transaction), not only when
the vault marks it used on-chain. See §12.

## 7. Merkle tree (XMSS-style, height 10)

```
node[0][k]   = leaf_k                                          k = 0..1023
node[l][k]   = NODE(pubSeed, l, k, node[l−1][2k], node[l−1][2k+1])   l = 1..10
root         = node[10][0]
```

Authentication path of leaf `i`: `auth[l] = node[l][(i >> l) ^ 1]` for `l = 0..9`.

Root from path:

```
x = leaf'; idx = i
for l = 1..10:
    s = auth[l−1]
    if ((i >> (l−1)) & 1) == 0:  x = NODE(pubSeed, l, i >> l, x, s)
    else:                        x = NODE(pubSeed, l, i >> l, s, x)
valid  ⇔  i < 1024  ∧  x == root
```

The **public key of a key set** is the pair `(root, pubSeed)`. The vault stores
both; a rotation replaces both.

## 8. Messages

### 8.1 Domain tags

```
DOMAIN_TAG(NAME) = H(utf8("STOQ/v1/" ‖ NAME))
```

| NAME | purpose | stage |
|---|---|---|
| `WITHDRAW` | withdraw ETH or ERC-20 from vault | 2 |
| `ROTATE` | replace `(root, pubSeed)` with a new key set | 2 |

Further actions (e.g. `QUEUE_WITHDRAW`, `CANCEL_WITHDRAW`, `SET_TIMELOCK`,
`MIGRATE`) are added later by appending rows here; their tags follow the same
rule.

### 8.2 Signed message

```
message = H( abi.encode(bytes32 DOMAIN_TAG, uint256 chainId, address vault, uint256 nonce, bytes32 payload) )
        = H( DOMAIN_TAG ‖ u256(chainId) ‖ 0x00×12 ‖ addr(vault) ‖ u256(nonce) ‖ payload )   // 160 bytes in
```

- `chainId`: EIP-155 chain id of the chain the vault lives on (`block.chainid`).
- `vault`: address of the vault contract (`address(this)`).
- `nonce`: the vault's current nonce *before* the action; the vault increments
  it on every successful signed action.
- `payload`: 32-byte hash of the action parameters (§8.3).

### 8.3 Payload layouts

`payload = H(abi.encode(...))` of exactly these Solidity types, in this order:

**WITHDRAW**
```
abi.encode(address token, address to, uint256 amount, address relayer, uint256 relayerFee, uint256 deadline)
```
- `token`: ERC-20 address, or `address(0)` for native ETH.
- `to`: recipient.
- `amount`: amount delivered to `to` (before any protocol fee semantics defined in stage 6).
- `relayer`: address allowed to collect `relayerFee` (stage 9). `address(0)` = no relayer; `relayerFee` must then be 0.
- `relayerFee`: fee paid to `relayer` in the same `token`.
- `deadline`: unix timestamp (seconds); invalid if `block.timestamp > deadline`.

**ROTATE**
```
abi.encode(bytes32 newRoot, bytes32 newPubSeed)
```

## 9. Packed signature encoding (on-chain calldata and transport)

```
sig = u32(leafIndex) ‖ σ_0 ‖ … ‖ σ_66 ‖ auth[0] ‖ … ‖ auth[9]
```

| offset | length | field |
|---|---|---|
| 0 | 4 | `leafIndex` (u32 BE, must be < 1024) |
| 4 | 2144 | `σ_0..σ_66` (67 × 32) |
| 2148 | 320 | `auth[0..9]` (10 × 32) |
| | **2468** | total |

Any other length is invalid.

## 10. Seed and key-set derivation

1. **Mnemonic**: BIP39, English wordlist, 24 words (256-bit entropy).
   This seed is separate from any ordinary (ECDSA) wallet seed.
2. **Master seed**: standard BIP39 seed, `PBKDF2-HMAC-SHA512(password = NFKD(mnemonic), salt = "mnemonic", 2048 iterations, 64 bytes)`.
   The BIP39 passphrase is always the empty string in v1.
3. **Key-set context**:
   ```
   ctx = u256(chainId) ‖ u32(vaultIndex) ‖ u32(setIndex)        // 40 bytes
   ```
   - `chainId`: chain the vault lives on.
   - `vaultIndex`: 0 for the user's first vault from this seed, 1, 2, … for more.
   - `setIndex`: 0 for the initial key set, +1 on every rotation.
4. **Seeds**:
   ```
   skSeed  = H(utf8("STOQ/v1/sk_seed")  ‖ masterSeed ‖ ctx)
   pubSeed = H(utf8("STOQ/v1/pub_seed") ‖ masterSeed ‖ ctx)
   ```

Consequences:
- Same mnemonic + same `(chainId, vaultIndex, setIndex)` → same `root` (recovery from seed alone).
- Different chain / vault / set → independent keys, so a WOTS key is never
  shared between two vaults or two chains (sharing would break the one-time rule).
- Recovery: derive `setIndex = 0, 1, 2, …` until `(root, pubSeed)` equals the
  vault's on-chain value.

`skSeed` and `masterSeed` never leave the browser. `pubSeed` is public.

## 11. Optional encrypted seed storage (client)

```
salt  = 16 random bytes
iv    = 12 random bytes
key   = PBKDF2-HMAC-SHA256(utf8(password), salt, iterations ≥ 600 000, 32 bytes)
ct    = AES-256-GCM(key, iv, plaintext = utf8(mnemonic), aad = utf8("STOQ/v1/seed-vault"))
store = JSON { "v": 1, "kdf": "PBKDF2-SHA256", "iterations": N, "salt": hex, "iv": hex, "ct": hex }
```

Decryption must reject `iterations < 600000` and `v ≠ 1`. The mnemonic is never
stored in plaintext and never written to logs or the console.

## 12. Client leaf-selection rules (normative for every client)

1. The next leaf is the lowest index that is neither set in the vault's
   on-chain used-leaf bitmap **nor** in the client's local *burned* set.
2. A leaf is added to the burned set **before** its signature leaves the
   signing context (worker), and is never removed.
3. After recovery from seed only (no local state), a client must also treat as
   burned every leaf that appears in any past transaction calldata to the vault
   (including reverted ones), e.g. via the indexer (stage 10); until that is
   available it must start from `max(used leaf) + 1` and warn the user.
4. Warn the user when fewer than 50 unburned leaves remain; rotate before 0.

---

## Appendix A — actions added in stages 6–7 (append-only; no existing byte changed)

### A.1 New domain tags (same rule as §8.1)

| NAME | purpose | stage |
|---|---|---|
| `QUEUE` | queue a timelocked operation | 6 |
| `CANCEL` | cancel a queued operation | 6 |
| `SET_DELAY` | set the vault's withdrawal timelock delay | 6 |
| `SET_THRESHOLD` | set a per-token instant-withdraw threshold | 6 |
| `MIGRATE` | emergency migration via the registry | 7 |

### A.2 Payloads

```
SET_DELAY      : H(abi.encode(uint256 newDelay))                       // seconds, ≤ 30 days
SET_THRESHOLD  : H(abi.encode(address token, uint256 newThreshold))
CANCEL         : H(abi.encode(uint256 queueId))
QUEUE          : H(abi.encode(bytes32 innerTag, bytes32 innerPayload))
                 innerTag ∈ {WITHDRAW, ROTATE, SET_DELAY, SET_THRESHOLD} DOMAIN_TAGs,
                 innerPayload = the payload that action would have (§8.3 / above)
MIGRATE        : H(abi.encode(address account, address token, uint256 amount, address destinationVault, uint256 deadline))
```

For `MIGRATE`, the message fields of §8.2 are: `vault = address(registry)`,
`nonce = registry.nonces(account)`.

### A.3 Withdrawal amounts and protocol fee (stage 6)

The vault debits `amount + relayerFee`. The protocol fee is
`floor(amount × feeBps / 10000)` with `feeBps ≤ 50` (0.5 %, hard-coded) and is
deducted from `amount`: `to` receives `amount − protocolFee`, `relayer` receives
`relayerFee`. If the fee transfer to the fee recipient fails, the fee is skipped
(the user receives the full `amount`); fee infrastructure can never block a withdrawal.

### A.4 Timelock rules (stage 6)

While `delay > 0`:
- `withdraw` is instant only if `amount + relayerFee < threshold[token]`
  (default threshold 0 ⇒ every withdrawal must be queued);
- `rotateRoot`, decreasing `delay`, and raising a threshold must be queued;
- increasing `delay`, lowering a threshold, and `cancel` are instant.
Queued operations execute after `delay` (snapshotted at queue time) and can be
executed by anyone; they do not consume a nonce or a leaf at execution.

### A.5 Registry key set (stage 7, client convention)

The emergency registry commitment uses its own key set so it never shares leaves
with a vault: `ctx = (chainId, vaultIndex = 0xFFFFFFFF, setIndex = 0)` in §10.
Commitment: `H(abi.encode(bytes32 root, bytes32 pubSeed))`.
