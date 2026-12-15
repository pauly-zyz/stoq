// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VaultBase} from "./utils/VaultBase.sol";
import {StoqVault} from "../src/StoqVault.sol";

contract TimelockTest is VaultBase {
    function _enable(uint256 d) internal {
        bytes memory sig = _signNext(vault.SET_DELAY(), keccak256(abi.encode(d)));
        vault.setDelay(d, sig);
    }

    function _qp(bytes32 tag, bytes32 payload) internal pure returns (bytes32) {
        return keccak256(abi.encode(tag, payload));
    }

    function test_enableAndInstantBelowThreshold() public {
        _enable(1 days);
        assertEq(vault.delay(), 1 days);
        bytes memory sig = _signNext(vault.SET_THRESHOLD(), keccak256(abi.encode(address(usdg), uint256(0))));
        vault.setThreshold(address(usdg), 0, sig); // lowering is instant
        // threshold 0 => every withdrawal queued
        uint256 dl = block.timestamp + 60;
        sig = _signNext(vault.WITHDRAW(), _wp(address(usdg), alice, 1, address(0), 0, dl));
        vm.expectRevert(StoqVault.TimelockRequired.selector);
        vault.withdraw(address(usdg), alice, 1, address(0), 0, dl, sig);
    }

    function test_raiseThresholdMustBeQueued() public {
        _enable(1 days);
        bytes32 p = keccak256(abi.encode(address(usdg), uint256(100e6)));
        bytes memory sig = _signNext(vault.SET_THRESHOLD(), p);
        vm.expectRevert(StoqVault.TimelockRequired.selector);
        vault.setThreshold(address(usdg), 100e6, sig);
        nextLeaf--; // leaf not consumed on-chain, but SPEC §12 says burned: use the next one anyway
        nextLeaf++;
        sig = _signNext(vault.QUEUE(), _qp(vault.SET_THRESHOLD(), p));
        uint256 id = vault.queueSetThreshold(address(usdg), 100e6, sig);
        vm.expectRevert(StoqVault.TooEarly.selector);
        vault.executeSetThreshold(id, address(usdg), 100e6);
        vm.warp(block.timestamp + 1 days);
        vault.executeSetThreshold(id, address(usdg), 100e6);
        assertEq(vault.threshold(address(usdg)), 100e6);
        // now small withdrawals are instant, large ones are not
        _withdraw(address(usdg), alice, 99e6);
        uint256 dl = block.timestamp + 60;
        sig = _signNext(vault.WITHDRAW(), _wp(address(usdg), alice, 100e6, address(0), 0, dl));
        vm.expectRevert(StoqVault.TimelockRequired.selector);
        vault.withdraw(address(usdg), alice, 100e6, address(0), 0, dl, sig);
    }

    function test_queueExecuteWithdraw() public {
        _enable(2 days);
        uint256 dl = block.timestamp + 60;
        bytes32 wp = _wp(address(0), alice, 5 ether, address(0), 0, dl);
        bytes memory sig = _signNext(vault.QUEUE(), _qp(vault.WITHDRAW(), wp));
        uint256 id = vault.queueWithdraw(address(0), alice, 5 ether, address(0), 0, dl, sig);
        vm.warp(block.timestamp + 2 days - 1);
        vm.expectRevert(StoqVault.TooEarly.selector);
        vault.executeWithdraw(id, address(0), alice, 5 ether, address(0), 0, dl);
        vm.warp(block.timestamp + 1);
        vm.expectRevert(StoqVault.OpMismatch.selector);
        vault.executeWithdraw(id, address(0), makeAddr("mallory"), 5 ether, address(0), 0, dl);
        vm.prank(makeAddr("anyone"));
        vault.executeWithdraw(id, address(0), alice, 5 ether, address(0), 0, dl);
        assertEq(alice.balance, 5 ether);
        vm.expectRevert(StoqVault.NotQueued.selector);
        vault.executeWithdraw(id, address(0), alice, 5 ether, address(0), 0, dl);
    }

    function test_cancel() public {
        _enable(1 days);
        uint256 dl = block.timestamp + 60;
        bytes32 wp = _wp(address(0), makeAddr("thief"), 50 ether, address(0), 0, dl);
        bytes memory sig = _signNext(vault.QUEUE(), _qp(vault.WITHDRAW(), wp));
        uint256 id = vault.queueWithdraw(address(0), makeAddr("thief"), 50 ether, address(0), 0, dl, sig);
        sig = _signNext(vault.CANCEL(), keccak256(abi.encode(id)));
        vault.cancel(id, sig);
        vm.warp(block.timestamp + 2 days);
        vm.expectRevert(StoqVault.NotQueued.selector);
        vault.executeWithdraw(id, address(0), makeAddr("thief"), 50 ether, address(0), 0, dl);
    }

    function test_cancelUnknownReverts() public {
        bytes memory sig = _signNext(vault.CANCEL(), keccak256(abi.encode(uint256(99))));
        vm.expectRevert(StoqVault.NotQueued.selector);
        vault.cancel(99, sig);
    }

    function test_rotationQueuedWhenEnabled() public {
        _enable(1 days);
        bytes32 r = ks2.root();
        bytes32 p = ks2.pubSeed();
        bytes32 rp = keccak256(abi.encode(r, p));
        bytes memory sig = _signNext(vault.ROTATE(), rp);
        vm.expectRevert(StoqVault.TimelockRequired.selector);
        vault.rotateRoot(r, p, sig);
        sig = _signNext(vault.QUEUE(), _qp(vault.ROTATE(), rp));
        uint256 id = vault.queueRotate(r, p, sig);
        vm.warp(block.timestamp + 1 days);
        vault.executeRotate(id, r, p);
        assertEq(vault.root(), r);
        assertEq(vault.keySetIndex(), 1);
    }

    function test_decreaseDelayQueued_increaseInstant() public {
        _enable(1 days);
        _enable(3 days); // increase: instant
        bytes memory sig = _signNext(vault.SET_DELAY(), keccak256(abi.encode(uint256(0))));
        vm.expectRevert(StoqVault.TimelockRequired.selector);
        vault.setDelay(0, sig);
        sig = _signNext(vault.QUEUE(), _qp(vault.SET_DELAY(), keccak256(abi.encode(uint256(0)))));
        uint256 id = vault.queueSetDelay(0, sig);
        vm.warp(block.timestamp + 3 days);
        vault.executeSetDelay(id, 0);
        assertEq(vault.delay(), 0);
    }

    function test_delayCap() public {
        uint256 d = 31 days;
        bytes memory sig = _signNext(vault.SET_DELAY(), keccak256(abi.encode(d)));
        vm.expectRevert(StoqVault.DelayTooLong.selector);
        vault.setDelay(d, sig);
    }

    function test_queueSignatureCannotBeUsedDirectly() public {
        uint256 dl = block.timestamp + 60;
        bytes32 wp = _wp(address(0), alice, 1 ether, address(0), 0, dl);
        // signed as QUEUE, submitted as direct WITHDRAW -> different domain tag -> invalid
        bytes memory sig = _signNext(vault.QUEUE(), _qp(vault.WITHDRAW(), wp));
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
    }
}
