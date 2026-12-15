// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, stdJson} from "forge-std/Test.sol";
import {VerifierHarness} from "./utils/VerifierHarness.sol";
import {WotsRef, TestKeySet} from "./utils/WotsRef.sol";

/// @notice Cross-implementation vectors: TypeScript (fixture) <-> Solidity.
contract WotsVerifierTest is Test {
    using stdJson for string;

    VerifierHarness h;
    string json;
    bytes32 root;
    bytes32 pubSeed;

    function setUp() public {
        h = new VerifierHarness();
        json = vm.readFile("test/fixtures/wots_vectors.json");
        root = json.readBytes32(".root");
        pubSeed = json.readBytes32(".pubSeed");
    }

    // ---------------------------------------------------------------- TS -> Sol
    function test_fixture_validCasesVerify() public view {
        for (uint256 i; i < 4; ++i) {
            string memory p = string.concat(".cases[", vm.toString(i), "]");
            bytes32 m = json.readBytes32(string.concat(p, ".message"));
            bytes memory sig = json.readBytes(string.concat(p, ".signature.packed"));
            (bool ok, uint256 leaf) = h.verify(root, pubSeed, m, sig);
            assertTrue(ok, json.readString(string.concat(p, ".name")));
            assertEq(leaf, json.readUint(string.concat(p, ".signature.leafIndex")));
        }
    }

    function test_fixture_invalidCasesRejected() public view {
        for (uint256 i; i < 8; ++i) {
            string memory p = string.concat(".invalid[", vm.toString(i), "]");
            (bool ok,) = h.verify(root, pubSeed, json.readBytes32(string.concat(p, ".message")), json.readBytes(string.concat(p, ".packed")));
            assertFalse(ok, json.readString(string.concat(p, ".name")));
        }
    }

    function test_fixture_messageAndPayloadEncoding() public view {
        assertEq(json.readBytes32(".domainTags.WITHDRAW"), keccak256("STOQ/v1/WITHDRAW"));
        assertEq(json.readBytes32(".domainTags.ROTATE"), keccak256("STOQ/v1/ROTATE"));
        for (uint256 i; i < 4; ++i) {
            string memory p = string.concat(".cases[", vm.toString(i), "]");
            bytes32 payload;
            if (keccak256(bytes(json.readString(string.concat(p, ".action")))) == keccak256("WITHDRAW")) {
                payload = keccak256(
                    abi.encode(
                        json.readAddress(string.concat(p, ".params.token")),
                        json.readAddress(string.concat(p, ".params.to")),
                        vm.parseUint(json.readString(string.concat(p, ".params.amount"))),
                        json.readAddress(string.concat(p, ".params.relayer")),
                        vm.parseUint(json.readString(string.concat(p, ".params.relayerFee"))),
                        vm.parseUint(json.readString(string.concat(p, ".params.deadline")))
                    )
                );
            } else {
                payload = keccak256(
                    abi.encode(json.readBytes32(string.concat(p, ".params.newRoot")), json.readBytes32(string.concat(p, ".params.newPubSeed")))
                );
            }
            assertEq(payload, json.readBytes32(string.concat(p, ".payload")));
            bytes memory pre = abi.encode(
                json.readBytes32(string.concat(p, ".domainTag")),
                vm.parseUint(json.readString(string.concat(p, ".chainId"))),
                json.readAddress(string.concat(p, ".vault")),
                vm.parseUint(json.readString(string.concat(p, ".nonce"))),
                payload
            );
            assertEq(pre, json.readBytes(string.concat(p, ".preimage")));
            assertEq(keccak256(pre), json.readBytes32(string.concat(p, ".message")));
        }
    }

    function test_fixture_primitives() public view {
        for (uint256 i; i < 3; ++i) {
            string memory p = string.concat(".primitives.tweak[", vm.toString(i), "]");
            assertEq(
                WotsRef.T(json.readUint(string.concat(p, ".type")), json.readUint(string.concat(p, ".a")), json.readUint(string.concat(p, ".b")), json.readUint(string.concat(p, ".c"))),
                json.readBytes32(string.concat(p, ".value"))
            );
        }
        for (uint256 i; i < 2; ++i) {
            string memory p = string.concat(".primitives.F[", vm.toString(i), "]");
            assertEq(
                WotsRef.F(
                    json.readBytes32(string.concat(p, ".pubSeed")),
                    json.readUint(string.concat(p, ".leafIndex")),
                    json.readUint(string.concat(p, ".chainIndex")),
                    json.readUint(string.concat(p, ".step")),
                    json.readBytes32(string.concat(p, ".input"))
                ),
                json.readBytes32(string.concat(p, ".output"))
            );
            p = string.concat(".primitives.node[", vm.toString(i), "]");
            assertEq(
                WotsRef.node(
                    json.readBytes32(string.concat(p, ".pubSeed")),
                    json.readUint(string.concat(p, ".level")),
                    json.readUint(string.concat(p, ".index")),
                    json.readBytes32(string.concat(p, ".left")),
                    json.readBytes32(string.concat(p, ".right"))
                ),
                json.readBytes32(string.concat(p, ".output"))
            );
        }
        for (uint256 i; i < 3; ++i) {
            string memory p = string.concat(".primitives.digits[", vm.toString(i), "]");
            uint256[] memory want = json.readUintArray(string.concat(p, ".digits"));
            uint256[67] memory got = WotsRef.digits(json.readBytes32(string.concat(p, ".message")));
            for (uint256 j; j < 67; ++j) assertEq(got[j], want[j]);
        }
    }

    /// @notice Solidity key generation from the TS-derived skSeed reproduces the TS root
    ///         (all 1024 leaves, ~1.1M keccak). Proves keygen is byte-identical.
    function test_fixture_fullKeygenRootMatchesTypeScript() public {
        TestKeySet ks = new TestKeySet(json.readBytes32(".skSeed"), pubSeed, 1024);
        assertEq(ks.root(), root);
        assertEq(ks.leafAt(0), json.readBytes32(".cases[0].leaf"));
    }

    // ---------------------------------------------------------------- Sol signer -> verifier
    function testFuzz_solSignerVerifies(bytes32 m, uint8 leafSeed) public {
        TestKeySet ks = new TestKeySet(keccak256("sk"), keccak256("ps"), 8);
        uint256 leaf = leafSeed % 8;
        bytes memory sig = ks.sign(leaf, m);
        assertEq(sig.length, 2468);
        (bool ok, uint256 li) = h.verify(ks.root(), ks.pubSeed(), m, sig);
        assertTrue(ok);
        assertEq(li, leaf);
    }

    // ---------------------------------------------------------------- negative fuzz
    function testFuzz_bitFlipRejected(uint256 bit) public view {
        bytes32 m = json.readBytes32(".cases[0].message");
        bytes memory sig = json.readBytes(".cases[0].signature.packed");
        bit = bound(bit, 0, 2468 * 8 - 1);
        sig[bit >> 3] = bytes1(uint8(sig[bit >> 3]) ^ uint8(1 << (bit & 7)));
        (bool ok,) = h.verify(root, pubSeed, m, sig);
        assertFalse(ok);
    }

    function testFuzz_otherMessageRejected(bytes32 m) public view {
        bytes32 good = json.readBytes32(".cases[0].message");
        vm.assume(m != good);
        (bool ok,) = h.verify(root, pubSeed, m, json.readBytes(".cases[0].signature.packed"));
        assertFalse(ok);
    }

    function testFuzz_randomSignatureRejected(bytes32 m, bytes32 seed) public view {
        bytes memory sig = new bytes(2468);
        for (uint256 i; i < 2468; i += 32) {
            bytes32 r = keccak256(abi.encode(seed, i));
            assembly { mstore(add(add(sig, 0x20), i), r) }
        }
        sig[0] = 0; sig[1] = 0; // keep leafIndex in range
        (bool ok,) = h.verify(root, pubSeed, m, sig);
        assertFalse(ok);
    }

    function testFuzz_wrongLengthRejected(uint16 len) public view {
        vm.assume(len != 2468);
        bytes memory sig = json.readBytes(".cases[0].signature.packed");
        bytes memory s2 = new bytes(len);
        for (uint256 i; i < len && i < sig.length; ++i) s2[i] = sig[i];
        (bool ok,) = h.verify(root, pubSeed, json.readBytes32(".cases[0].message"), s2);
        assertFalse(ok);
    }

    function test_leafIndexOutOfRangeRejected() public view {
        bytes memory sig = json.readBytes(".cases[0].signature.packed");
        sig[2] = 0x04; // leafIndex = 1024
        (bool ok,) = h.verify(root, pubSeed, json.readBytes32(".cases[0].message"), sig);
        assertFalse(ok);
        sig[0] = 0xff;
        (ok,) = h.verify(root, pubSeed, json.readBytes32(".cases[0].message"), sig);
        assertFalse(ok);
    }

    function test_wrongRootOrSeedRejected() public view {
        bytes memory sig = json.readBytes(".cases[0].signature.packed");
        bytes32 m = json.readBytes32(".cases[0].message");
        (bool ok,) = h.verify(bytes32(uint256(root) ^ 1), pubSeed, m, sig);
        assertFalse(ok);
        (ok,) = h.verify(root, bytes32(uint256(pubSeed) ^ 1), m, sig);
        assertFalse(ok);
    }

    // ---------------------------------------------------------------- gas
    function test_gas_verify() public {
        for (uint256 i; i < 4; ++i) {
            string memory p = string.concat(".cases[", vm.toString(i), "]");
            bytes32 m = json.readBytes32(string.concat(p, ".message"));
            bytes memory sig = json.readBytes(string.concat(p, ".signature.packed"));
            (uint256 g, bool ok) = h.measure(root, pubSeed, m, sig);
            assertTrue(ok);
            emit log_named_uint(string.concat("WotsVerifier.verify gas ", json.readString(string.concat(p, ".name"))), g);
        }
    }
}
