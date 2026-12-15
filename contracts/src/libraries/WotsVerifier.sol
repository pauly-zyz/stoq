// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title WotsVerifier
/// @notice On-chain verification of STOQ WOTS+ (w=16, keccak256) signatures with an
///         XMSS-style Merkle proof (height 10). Byte layout: SPEC.md §3-§9.
/// @dev    Pure function, assembly-optimized. Uses memory past the free memory
///         pointer as scratch space without moving it (allowed for memory-safe code).
library WotsVerifier {
    uint256 internal constant SIG_BYTES = 2468;
    uint256 internal constant NUM_LEAVES = 1024;

    /// @param root     Merkle root of the key set
    /// @param pubSeed  public seed of the key set
    /// @param message  32-byte signed message (SPEC §8.2)
    /// @param sig      packed signature (SPEC §9)
    /// @return valid      true iff the signature is valid for (root, pubSeed, message)
    /// @return leafIndex  the one-time key index used (meaningful only if valid)
    function verify(bytes32 root, bytes32 pubSeed, bytes32 message, bytes calldata sig)
        internal
        pure
        returns (bool valid, uint256 leafIndex)
    {
        assembly ("memory-safe") {
            // ---- length + leaf index checks ----------------------------------
            if eq(sig.length, SIG_BYTES) {
                leafIndex := shr(224, calldataload(sig.offset))
                if lt(leafIndex, NUM_LEAVES) {
                    // p: [pubSeed | tweak | value | value2] (128 bytes) chain + node scratch
                    // q: [pubSeed | T(LEAF,i,0,0) | pk_0 .. pk_66] (2208 bytes) leaf preimage
                    let p := mload(0x40)
                    let q := add(p, 0x80)
                    let pt := add(p, 0x20)
                    let pv := add(p, 0x40)
                    mstore(p, pubSeed)
                    mstore(q, pubSeed)
                    mstore(add(q, 0x20), or(shl(96, 1), shl(64, leafIndex)))

                    let sigPtr := add(sig.offset, 4)
                    let pkPtr := add(q, 0x40)
                    let chainBase := shl(64, leafIndex) // type 0 (CHAIN), a = leafIndex
                    let csum := 0

                    // ---- 64 message chains -----------------------------------
                    for { let j := 0 } lt(j, 64) { j := add(j, 1) } {
                        // digit j: high nibble first (big-endian base-w)
                        let b := byte(shr(1, j), message)
                        let d := and(shr(mul(4, iszero(and(j, 1))), b), 0x0f)
                        csum := add(csum, sub(15, d))
                        // value lives in memory at p+0x40; tweak step field increments in place
                        mstore(pv, calldataload(add(sigPtr, shl(5, j))))
                        let t := or(chainBase, shl(32, j))
                        let end := or(t, 15)
                        for { t := or(t, d) } lt(t, end) { t := add(t, 1) } {
                            mstore(pt, t)
                            mstore(pv, keccak256(p, 0x60))
                        }
                        mstore(add(pkPtr, shl(5, j)), mload(pv))
                    }

                    // ---- 3 checksum chains (csum as 3 big-endian nibbles) ------
                    for { let j := 64 } lt(j, 67) { j := add(j, 1) } {
                        let d := and(shr(mul(4, sub(66, j)), csum), 0x0f)
                        // value lives in memory at p+0x40; tweak step field increments in place
                        mstore(pv, calldataload(add(sigPtr, shl(5, j))))
                        let t := or(chainBase, shl(32, j))
                        let end := or(t, 15)
                        for { t := or(t, d) } lt(t, end) { t := add(t, 1) } {
                            mstore(pt, t)
                            mstore(pv, keccak256(p, 0x60))
                        }
                        mstore(add(pkPtr, shl(5, j)), mload(pv))
                    }

                    // ---- leaf = H(pubSeed | T(LEAF,i) | pk_0..pk_66) -----------
                    let node := keccak256(q, 2208)

                    // ---- Merkle path (auth starts at byte 4 + 67*32 = 2148) ---
                    let authPtr := add(sig.offset, 2148)
                    for { let l := 1 } lt(l, 11) { l := add(l, 1) } {
                        let s := calldataload(add(authPtr, shl(5, sub(l, 1))))
                        mstore(add(p, 0x20), or(shl(97, 1), or(shl(64, l), shl(32, shr(l, leafIndex)))))
                        switch and(shr(sub(l, 1), leafIndex), 1)
                        case 0 {
                            mstore(add(p, 0x40), node)
                            mstore(add(p, 0x60), s)
                        }
                        default {
                            mstore(add(p, 0x40), s)
                            mstore(add(p, 0x60), node)
                        }
                        node := keccak256(p, 0x80)
                    }
                    valid := eq(node, root)
                }
            }
        }
    }
}
