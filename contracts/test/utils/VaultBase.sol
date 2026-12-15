// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {StoqVault} from "../../src/StoqVault.sol";
import {StoqVaultFactory} from "../../src/StoqVaultFactory.sol";
import {TestKeySet} from "./WotsRef.sol";
import {MockERC20} from "./Mocks.sol";

abstract contract VaultBase is Test {
    StoqVaultFactory factory;
    StoqVault vault;
    TestKeySet ks;
    TestKeySet ks2;
    MockERC20 usdg;

    address owner = makeAddr("safe");
    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice");
    address relayer = makeAddr("relayer");
    uint256 nextLeaf;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        factory = new StoqVaultFactory(owner, 0, treasury);
        ks = new TestKeySet(keccak256("sk1"), keccak256("ps1"), 48);
        ks2 = new TestKeySet(keccak256("sk2"), keccak256("ps2"), 8);
        vault = StoqVault(payable(factory.createVault(ks.root(), ks.pubSeed())));
        usdg = new MockERC20("USDG", "USDG", 6);
        vm.deal(address(vault), 100 ether);
        usdg.mint(address(vault), 1_000_000e6);
    }

    function _msg(StoqVault v, bytes32 tag, bytes32 payload) internal view returns (bytes32) {
        return keccak256(abi.encode(tag, block.chainid, address(v), v.nonce(), payload));
    }

    function _sign(TestKeySet k, uint256 leaf, bytes32 m) internal view returns (bytes memory) {
        return k.sign(leaf, m);
    }

    function _signNext(bytes32 tag, bytes32 payload) internal returns (bytes memory) {
        return ks.sign(nextLeaf++, _msg(vault, tag, payload));
    }

    function _wp(address token, address to, uint256 amount, address rel, uint256 fee, uint256 deadline) internal pure returns (bytes32) {
        return keccak256(abi.encode(token, to, amount, rel, fee, deadline));
    }

    function _withdraw(address token, address to, uint256 amount) internal {
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(token, to, amount, address(0), 0, dl));
        vault.withdraw(token, to, amount, address(0), 0, dl, sig);
    }
}
