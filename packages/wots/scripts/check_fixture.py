#!/usr/bin/env python3
"""
Independent re-implementation of SPEC.md (written from the spec, not from the
TypeScript code). Recomputes everything in contracts/test/fixtures/wots_vectors.json
from the mnemonic and fails loudly on any byte difference.

Requires: pip install pycryptodome
"""
import hashlib, json, os, sys, unicodedata
from Crypto.Hash import keccak

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
FIX = os.path.join(ROOT, "contracts/test/fixtures/wots_vectors.json")

N, W, LEN1, LEN2, LEN, H_T = 32, 16, 64, 3, 67, 10

def H(b: bytes) -> bytes:
    k = keccak.new(digest_bits=256); k.update(b); return k.digest()

def u32(x): return x.to_bytes(4, "big")
def u256(x): return x.to_bytes(32, "big")
def T(t, a, b, c): return b"\x00" * 16 + u32(t) + u32(a) + u32(b) + u32(c)
def hx(b): return "0x" + b.hex()
def unhex(s): return bytes.fromhex(s[2:])

def digits(m: bytes):
    d = []
    for byte in m: d += [byte >> 4, byte & 15]
    cs = sum(15 - x for x in d)
    return d + [(cs >> 8) & 15, (cs >> 4) & 15, cs & 15]

def chain(ps, x, s, t, i, j):
    for k in range(s, s + t): x = H(ps + T(0, i, j, k) + x)
    return x

def node(ps, lvl, k, l, r): return H(ps + T(2, lvl, k, 0) + l + r)
def leaf_hash(ps, i, ends): return H(ps + T(1, i, 0, 0) + b"".join(ends))

def keygen_leaf(sk, ps, i):
    return leaf_hash(ps, i, [chain(ps, H(sk + ps + T(3, i, j, 0)), 0, 15, i, j) for j in range(LEN)])

def verify(root, ps, m, packed):
    if len(packed) != 4 + LEN * N + H_T * N: return False
    i = int.from_bytes(packed[:4], "big")
    if i >= 1024: return False
    d = digits(m)
    sig = [packed[4 + j * N: 4 + (j + 1) * N] for j in range(LEN)]
    auth = [packed[2148 + l * N: 2148 + (l + 1) * N] for l in range(H_T)]
    x = leaf_hash(ps, i, [chain(ps, sig[j], d[j], 15 - d[j], i, j) for j in range(LEN)])
    for l in range(1, H_T + 1):
        s = auth[l - 1]
        x = node(ps, l, i >> l, x, s) if ((i >> (l - 1)) & 1) == 0 else node(ps, l, i >> l, s, x)
    return x == root

def addr(a): return b"\x00" * 12 + unhex(a)

def check(cond, what):
    if not cond: print("FAIL:", what); sys.exit(1)

def main():
    fx = json.load(open(FIX))
    mn = unicodedata.normalize("NFKD", fx["mnemonic"]).encode()
    ms = hashlib.pbkdf2_hmac("sha512", mn, b"mnemonic", 2048, 64)
    check(hx(ms) == fx["masterSeed"], "masterSeed")
    ctx = fx["context"]
    def seeds(set_index):
        c = u256(int(ctx["chainId"])) + u32(ctx["vaultIndex"]) + u32(set_index)
        return H(b"STOQ/v1/sk_seed" + ms + c), H(b"STOQ/v1/pub_seed" + ms + c)
    sk, ps = seeds(ctx["setIndex"])
    check(hx(sk) == fx["skSeed"] and hx(ps) == fx["pubSeed"], "sk/pub seed")

    for t in fx["primitives"]["tweak"]:
        check(hx(T(t["type"], t["a"], t["b"], t["c"])) == t["value"], "tweak")
    for f in fx["primitives"]["F"]:
        check(hx(chain(unhex(f["pubSeed"]), unhex(f["input"]), f["step"], 1, f["leafIndex"], f["chainIndex"])) == f["output"], "F")
    for d in fx["primitives"]["digits"]:
        check(digits(unhex(d["message"])) == d["digits"], "digits")
    for nd in fx["primitives"]["node"]:
        check(hx(node(unhex(nd["pubSeed"]), nd["level"], nd["index"], unhex(nd["left"]), unhex(nd["right"]))) == nd["output"], "node")

    print("keygen 1024 leaves (python)...", flush=True)
    level = [keygen_leaf(sk, ps, i) for i in range(1024)]
    leaves = level
    for l in range(1, H_T + 1):
        level = [node(ps, l, k, level[2 * k], level[2 * k + 1]) for k in range(len(level) // 2)]
    root = level[0]
    check(hx(root) == fx["root"], "root")

    for name in ("WITHDRAW", "ROTATE"):
        check(hx(H(b"STOQ/v1/" + name.encode())) == fx["domainTags"][name], "domain tag " + name)

    for c in fx["cases"]:
        p = c["params"]
        if c["action"] == "WITHDRAW":
            payload = H(addr(p["token"]) + addr(p["to"]) + u256(int(p["amount"])) + addr(p["relayer"]) + u256(int(p["relayerFee"])) + u256(int(p["deadline"])))
        else:
            payload = H(unhex(p["newRoot"]) + unhex(p["newPubSeed"]))
        check(hx(payload) == c["payload"], c["name"] + " payload")
        pre = H(b"STOQ/v1/" + c["action"].encode()) + u256(int(c["chainId"])) + addr(c["vault"]) + u256(int(c["nonce"])) + payload
        check(hx(pre) == c["preimage"], c["name"] + " preimage")
        check(hx(H(pre)) == c["message"], c["name"] + " message")
        check(hx(leaves[c["signature"]["leafIndex"]]) == c["leaf"], c["name"] + " leaf")
        packed = unhex(c["signature"]["packed"])
        check(packed == u32(c["signature"]["leafIndex"]) + b"".join(map(unhex, c["signature"]["sigma"])) + b"".join(map(unhex, c["signature"]["authPath"])), c["name"] + " packing")
        check(verify(root, ps, unhex(c["message"]), packed), c["name"] + " verify")
    for c in fx["invalid"]:
        check(not verify(root, ps, unhex(c["message"]), unhex(c["packed"])), c["name"] + " must be invalid")

    nsk, nps = seeds(1)
    check(hx(nps) == fx["nextKeySet"]["pubSeed"], "next pubSeed")
    print(f"OK: fixture matches SPEC.md byte-for-byte ({len(fx['cases'])} valid, {len(fx['invalid'])} invalid cases)")

if __name__ == "__main__":
    main()
