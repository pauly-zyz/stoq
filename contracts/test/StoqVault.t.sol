// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VaultBase} from "./utils/VaultBase.sol";
import {StoqVault} from "../src/StoqVault.sol";
import {FalseToken, NoReturnToken, RevertingReceiver} from "./utils/Mocks.sol";

contract StoqVaultTest is VaultBase {
    // ---------------------------------------------------------------- init
    function test_initialState() public view {
        assertEq(vault.root(), ks.root());
        assertEq(vault.pubSeed(), ks.pubSeed());
        assertEq(vault.nonce(), 0);
        assertEq(vault.keySetIndex(), 0);
        assertEq(address(vault.factory()), address(factory));
        assertTrue(factory.isVault(address(vault)));
    }

    function test_cannotReinitialize() public {
        vm.prank(address(factory));
        vm.expectRevert(StoqVault.AlreadyInitialized.selector);
        vault.initialize(bytes32(uint256(1)), bytes32(uint256(2)));
        vm.expectRevert(StoqVault.NotFactory.selector);
        vault.initialize(bytes32(uint256(1)), bytes32(uint256(2)));
    }

    function test_implementationIsLocked() public {
        StoqVault impl = StoqVault(payable(factory.implementation()));
        vm.prank(address(factory));
        vm.expectRevert(StoqVault.AlreadyInitialized.selector);
        impl.initialize(bytes32(uint256(1)), bytes32(uint256(2)));
    }

    // ---------------------------------------------------------------- deposits
    function test_depositFromAnyone() public {
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(address(vault).balance, 101 ether);
        usdg.mint(alice, 5e6);
        vm.prank(alice);
        usdg.transfer(address(vault), 5e6);
    }

    // ---------------------------------------------------------------- withdraw
    function test_withdrawEth() public {
        _withdraw(address(0), alice, 1 ether);
        assertEq(alice.balance, 1 ether);
        assertEq(vault.nonce(), 1);
        assertTrue(vault.isLeafUsed(0));
        assertEq(vault.usedLeafCount(), 1);
    }

    function test_withdrawErc20() public {
        _withdraw(address(usdg), alice, 250e6);
        assertEq(usdg.balanceOf(alice), 250e6);
    }

    function test_withdrawNoReturnToken() public {
        NoReturnToken t = new NoReturnToken();
        t.mint(address(vault), 10);
        _withdraw(address(t), alice, 7);
        assertEq(t.balanceOf(alice), 7);
    }

    function test_withdrawFalseTokenReverts() public {
        FalseToken t = new FalseToken();
        t.mint(address(vault), 10);
        t.setFail(true);
        uint256 dl = block.timestamp + 1;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(t), alice, 5, address(0), 0, dl));
        vm.expectRevert();
        vault.withdraw(address(t), alice, 5, address(0), 0, dl, sig);
        // nothing consumed
        assertEq(vault.nonce(), 0);
        assertFalse(vault.isLeafUsed(0));
    }

    function test_withdrawWithRelayerFee() public {
        uint256 dl = block.timestamp + 60;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(usdg), alice, 100e6, relayer, 2e6, dl));
        vm.prank(makeAddr("anySender")); // sender is irrelevant
        vault.withdraw(address(usdg), alice, 100e6, relayer, 2e6, dl, sig);
        assertEq(usdg.balanceOf(alice), 100e6);
        assertEq(usdg.balanceOf(relayer), 2e6);
    }

    function test_senderIrrelevant(address sender) public {
        vm.assume(sender != address(0));
        uint256 dl = block.timestamp + 60;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl));
        vm.prank(sender);
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
        assertEq(alice.balance, 1 ether);
    }

    function test_revert_expired() public {
        uint256 dl = block.timestamp - 1;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), alice, 1, address(0), 0, dl));
        vm.expectRevert(StoqVault.Expired.selector);
        vault.withdraw(address(0), alice, 1, address(0), 0, dl, sig);
    }

    function test_revert_feeWithoutRelayer() public {
        uint256 dl = block.timestamp + 1;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), alice, 1, address(0), 1, dl));
        vm.expectRevert(StoqVault.InvalidRelayer.selector);
        vault.withdraw(address(0), alice, 1, address(0), 1, dl, sig);
    }

    function test_revert_zeroRecipient() public {
        uint256 dl = block.timestamp + 1;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), address(0), 1, address(0), 0, dl));
        vm.expectRevert(StoqVault.ZeroAddress.selector);
        vault.withdraw(address(0), address(0), 1, address(0), 0, dl, sig);
    }

    function test_revert_insufficientEth() public {
        uint256 dl = block.timestamp + 1;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), alice, 101 ether, address(0), 0, dl));
        vm.expectRevert(StoqVault.InsufficientBalance.selector);
        vault.withdraw(address(0), alice, 101 ether, address(0), 0, dl, sig);
    }

    function test_revert_recipientRejectsEth() public {
        address r = address(new RevertingReceiver());
        uint256 dl = block.timestamp + 1;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), r, 1, address(0), 0, dl));
        vm.expectRevert(StoqVault.EthTransferFailed.selector);
        vault.withdraw(address(0), r, 1, address(0), 0, dl, sig);
    }

    // ---------------------------------------------------------------- attacks
    function test_attack_replaySameSignature() public {
        uint256 dl = block.timestamp + 60;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl));
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
        // nonce moved on -> message differs -> signature invalid
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
    }

    function test_attack_leafReuseWithFreshNonce() public {
        _withdraw(address(0), alice, 1 ether); // uses leaf 0, nonce 0 -> 1
        // a VALID signature for the current nonce, but with the already-used leaf 0
        uint256 dl = block.timestamp + 60;
        bytes memory sig = ks.sign(0, _msg(vault, vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl)));
        vm.expectRevert(abi.encodeWithSelector(StoqVault.LeafAlreadyUsed.selector, 0));
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
    }

    function test_attack_tamperedParams() public {
        uint256 dl = block.timestamp + 60;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl));
        address mallory = makeAddr("mallory");
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), mallory, 1 ether, address(0), 0, dl, sig); // other recipient
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), alice, 2 ether, address(0), 0, dl, sig); // other amount
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(usdg), alice, 1 ether, address(0), 0, dl, sig); // other token
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl + 1, sig); // other deadline
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), alice, 0.9 ether, mallory, 0.1 ether, dl, sig); // inject relayer fee
    }

    function test_attack_relayerCannotChangeFee() public {
        uint256 dl = block.timestamp + 60;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(usdg), alice, 100e6, relayer, 1e6, dl));
        vm.startPrank(relayer);
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(usdg), alice, 100e6, relayer, 5e6, dl, sig);
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(usdg), alice, 100e6, makeAddr("otherRelayer"), 1e6, dl, sig);
        vm.stopPrank();
    }

    function test_attack_crossActionReplay() public {
        // a signature over the WITHDRAW payload bytes cannot be used as ROTATE, and vice versa
        bytes32 newRoot = ks2.root();
        bytes32 newSeed = ks2.pubSeed();
        bytes memory sig = ks.sign(0, _msg(vault, vault.WITHDRAW(), keccak256(abi.encode(newRoot, newSeed))));
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.rotateRoot(newRoot, newSeed, sig);
    }

    function test_attack_crossVaultReplay() public {
        // second vault with the SAME key set is impossible (same CREATE2 salt), so use another set
        // but sign a message bound to vault A and replay on vault B with identical keys via a fresh factory
        StoqVault b = StoqVault(payable(new StoqVault_Factory2().make(ks.root(), ks.pubSeed())));
        vm.deal(address(b), 10 ether);
        uint256 dl = block.timestamp + 60;
        bytes memory sig = ks.sign(5, _msg(vault, vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl)));
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        b.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig); // valid on A
    }

    function test_attack_crossChainReplay() public {
        uint256 dl = block.timestamp + 60;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl));
        vm.chainId(1);
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
    }

    function test_attack_wrongProof() public {
        uint256 dl = block.timestamp + 60;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl));
        sig[2467] = bytes1(uint8(sig[2467]) ^ 1); // last auth node
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
    }

    function test_attack_oldKeySetAfterRotation() public {
        bytes memory sig = _signNext(vault.ROTATE(), keccak256(abi.encode(ks2.root(), ks2.pubSeed())));
        vault.rotateRoot(ks2.root(), ks2.pubSeed(), sig);
        uint256 dl = block.timestamp + 60;
        bytes memory old = ks.sign(9, _msg(vault, vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl)));
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, old);
    }

    // ---------------------------------------------------------------- rotation
    function test_rotate() public {
        bytes memory sig = _signNext(vault.ROTATE(), keccak256(abi.encode(ks2.root(), ks2.pubSeed())));
        vault.rotateRoot(ks2.root(), ks2.pubSeed(), sig);
        assertEq(vault.root(), ks2.root());
        assertEq(vault.pubSeed(), ks2.pubSeed());
        assertEq(vault.keySetIndex(), 1);
        assertEq(vault.usedLeafCount(), 0); // fresh bitmap
        assertFalse(vault.isLeafUsed(0));
        // new set works, starting at leaf 0
        uint256 dl = block.timestamp + 60;
        bytes memory s2 = ks2.sign(0, _msg(vault, vault.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl)));
        vault.withdraw(address(0), alice, 1 ether, address(0), 0, dl, s2);
        assertEq(alice.balance, 1 ether);
    }

    function test_rotate_rejectsZeroKey() public {
        bytes32 seed2 = ks2.pubSeed();
        bytes memory sig = _signNext(vault.ROTATE(), keccak256(abi.encode(bytes32(0), seed2)));
        vm.expectRevert(StoqVault.InvalidKey.selector);
        vault.rotateRoot(bytes32(0), seed2, sig);
    }

    // ---------------------------------------------------------------- views
    function test_messageFor_matchesSpec() public view {
        bytes32 p = keccak256("p");
        assertEq(vault.messageFor(vault.WITHDRAW(), p), keccak256(abi.encode(keccak256("STOQ/v1/WITHDRAW"), block.chainid, address(vault), 0, p)));
    }

    function test_usedLeafWords() public {
        for (uint256 i; i < 3; ++i) _withdraw(address(0), alice, 1);
        uint256[4] memory w = vault.usedLeafWords();
        assertEq(w[0], 7);
        assertTrue(vault.isLeafUsed(5000)); // out of range reported as used
    }
}

import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";

contract StoqVault_Factory2 {
    function make(bytes32 r, bytes32 p) external returns (address) {
        return new StoqVaultFactory(address(this), 0, address(0)).createVault(r, p);
    }
}
