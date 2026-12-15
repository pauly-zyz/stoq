// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Straightforward (unoptimized) Solidity re-implementation of SPEC.md used
///         ONLY by tests: an independent signer to cross-check the TS library and the
///         assembly verifier.
library WotsRef {
    function T(uint256 t, uint256 a, uint256 b, uint256 c) internal pure returns (bytes32) {
        return bytes32((t << 96) | (a << 64) | (b << 32) | c);
    }

    /// @dev keccak256(a ‖ b ‖ c) using scratch memory (no allocation: keygen does ~1.1M of these).
    function h3(bytes32 a, bytes32 b, bytes32 c) internal pure returns (bytes32 r) {
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore(p, a)
            mstore(add(p, 0x20), b)
            mstore(add(p, 0x40), c)
            r := keccak256(p, 0x60)
        }
    }

    function F(bytes32 ps, uint256 i, uint256 j, uint256 k, bytes32 x) internal pure returns (bytes32) {
        return h3(ps, T(0, i, j, k), x);
    }

    function prf(bytes32 sk, bytes32 ps, uint256 i, uint256 j) internal pure returns (bytes32) {
        return h3(sk, ps, T(3, i, j, 0));
    }

    function node(bytes32 ps, uint256 l, uint256 k, bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(ps, T(2, l, k, 0), a, b));
    }

    function digits(bytes32 m) internal pure returns (uint256[67] memory d) {
        uint256 csum;
        for (uint256 k; k < 32; ++k) {
            uint8 b = uint8(m[k]);
            d[2 * k] = b >> 4;
            d[2 * k + 1] = b & 15;
        }
        for (uint256 i; i < 64; ++i) csum += 15 - d[i];
        d[64] = (csum >> 8) & 15;
        d[65] = (csum >> 4) & 15;
        d[66] = csum & 15;
    }

    function chain(bytes32 ps, uint256 i, uint256 j, uint256 s, uint256 t, bytes32 x) internal pure returns (bytes32) {
        for (uint256 k = s; k < s + t; ++k) x = F(ps, i, j, k, x);
        return x;
    }

    function leaf(bytes32 sk, bytes32 ps, uint256 i) internal pure returns (bytes32) {
        bytes32[67] memory pk;
        for (uint256 j; j < 67; ++j) pk[j] = chain(ps, i, j, 0, 15, prf(sk, ps, i, j));
        return keccak256(abi.encodePacked(ps, T(1, i, 0, 0), pk));
    }

    function sigma(bytes32 sk, bytes32 ps, uint256 i, bytes32 m) internal pure returns (bytes memory out) {
        uint256[67] memory d = digits(m);
        bytes32[67] memory sg;
        for (uint256 j; j < 67; ++j) sg[j] = chain(ps, i, j, 0, d[j], prf(sk, ps, i, j));
        out = abi.encodePacked(sg);
    }
}

/// @notice Test key set. The first `real` leaves are genuine WOTS+ keys; the rest
///         are dummy leaves (keeps setUp fast). With real = 1024 it is a full key set.
contract TestKeySet {
    bytes32 public immutable sk;
    bytes32 public immutable pubSeed;
    uint256 public immutable real;
    mapping(uint256 => mapping(uint256 => bytes32)) internal tree;

    constructor(bytes32 sk_, bytes32 pubSeed_, uint256 real_) {
        sk = sk_;
        pubSeed = pubSeed_;
        real = real_;
        for (uint256 i; i < 1024; ++i) {
            tree[0][i] = i < real_ ? WotsRef.leaf(sk_, pubSeed_, i) : keccak256(abi.encode("dummy", i));
        }
        for (uint256 l = 1; l <= 10; ++l) {
            for (uint256 k; k < (1024 >> l); ++k) {
                tree[l][k] = WotsRef.node(pubSeed_, l, k, tree[l - 1][2 * k], tree[l - 1][2 * k + 1]);
            }
        }
    }

    function root() external view returns (bytes32) {
        return tree[10][0];
    }

    function leafAt(uint256 i) external view returns (bytes32) {
        return tree[0][i];
    }

    function sign(uint256 i, bytes32 m) external view returns (bytes memory) {
        require(i < real, "not a real leaf");
        bytes memory out = abi.encodePacked(uint32(i), WotsRef.sigma(sk, pubSeed, i, m));
        for (uint256 l; l < 10; ++l) out = abi.encodePacked(out, tree[l][(i >> l) ^ 1]);
        return out;
    }
}
