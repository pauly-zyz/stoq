// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, stdJson} from "forge-std/Test.sol";
import {StoqVault} from "../src/StoqVault.sol";
import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";
import {MockERC20} from "./utils/Mocks.sol";

/// @notice End-to-end TS -> Solidity: the exact signatures produced by the TypeScript
///         library (fixture) are submitted to a real vault, in order, and must succeed.
contract FixtureReplayTest is Test {
    using stdJson for string;

    function test_replayTypeScriptSignaturesOnVault() public {
        string memory json = vm.readFile("test/fixtures/wots_vectors.json");
        address vaultAddr = json.readAddress(".cases[0].vault");
        assertEq(block.chainid, vm.parseUint(json.readString(".cases[0].chainId")));

        vm.prank(makeAddr("deployer")); // keep the fixture address (first CREATE of this test) free
        StoqVaultFactory f = new StoqVaultFactory(address(this), 0, address(0));
        address tmp = f.createVault(bytes32(uint256(7)), bytes32(uint256(7)));
        vm.etch(vaultAddr, tmp.code); // same EIP-1167 clone code at the fixture address
        StoqVault v = StoqVault(payable(vaultAddr));
        vm.prank(address(f));
        v.initialize(json.readBytes32(".root"), json.readBytes32(".pubSeed"));

        address tokenAddr = json.readAddress(".cases[1].params.token");
        deployCodeTo("Mocks.sol:MockERC20", abi.encode("T", "T", uint8(18)), tokenAddr);
        MockERC20(tokenAddr).mint(vaultAddr, 1e30);
        vm.deal(vaultAddr, 10 ether);
        vm.warp(1_800_000_000);

        for (uint256 i; i < 4; ++i) {
            string memory p = string.concat(".cases[", vm.toString(i), "]");
            bytes memory sig = json.readBytes(string.concat(p, ".signature.packed"));
            assertEq(v.nonce(), vm.parseUint(json.readString(string.concat(p, ".nonce"))));
            if (keccak256(bytes(json.readString(string.concat(p, ".action")))) == keccak256("WITHDRAW")) {
                _withdrawCase(json, p, v, sig);
            } else {
                bytes32 r = json.readBytes32(string.concat(p, ".params.newRoot"));
                v.rotateRoot(r, json.readBytes32(string.concat(p, ".params.newPubSeed")), sig);
                assertEq(v.root(), r);
                assertEq(r, json.readBytes32(".nextKeySet.root"));
            }
        }
        assertEq(v.nonce(), 4);
    }

    struct W {
        address token;
        address to;
        uint256 amount;
        address relayer;
        uint256 relayerFee;
        uint256 deadline;
    }

    function _readW(string memory json, string memory p) internal pure returns (W memory w) {
        w.token = json.readAddress(string.concat(p, ".params.token"));
        w.to = json.readAddress(string.concat(p, ".params.to"));
        w.amount = vm.parseUint(json.readString(string.concat(p, ".params.amount")));
        w.relayer = json.readAddress(string.concat(p, ".params.relayer"));
        w.relayerFee = vm.parseUint(json.readString(string.concat(p, ".params.relayerFee")));
        w.deadline = vm.parseUint(json.readString(string.concat(p, ".params.deadline")));
    }

    function _bal(address token, address who) internal view returns (uint256) {
        return token == address(0) ? who.balance : MockERC20(token).balanceOf(who);
    }

    function _withdrawCase(string memory json, string memory p, StoqVault v, bytes memory sig) internal {
        W memory w = _readW(json, p);
        uint256 before = _bal(w.token, w.to);
        v.withdraw(w.token, w.to, w.amount, w.relayer, w.relayerFee, w.deadline, sig);
        assertEq(_bal(w.token, w.to) - before, w.amount);
    }
}
