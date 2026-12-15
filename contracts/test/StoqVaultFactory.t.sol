// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VaultBase} from "./utils/VaultBase.sol";
import {StoqVault} from "../src/StoqVault.sol";
import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";
import {MockDiscount, RevertingReceiver, GasBurner, FalseToken} from "./utils/Mocks.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract StoqVaultFactoryTest is VaultBase {
    function test_predictMatchesCreate() public {
        bytes32 r = ks2.root();
        bytes32 p = ks2.pubSeed();
        address predicted = factory.predictVault(r, p);
        assertEq(predicted.code.length, 0);
        assertEq(factory.createVault(r, p), predicted);
        assertEq(factory.vaultCount(), 2);
    }

    function test_depositBeforeDeployIsSafe() public {
        bytes32 r = ks2.root();
        bytes32 p = ks2.pubSeed();
        address predicted = factory.predictVault(r, p);
        vm.deal(predicted, 1 ether); // funds sent to the counterfactual address
        usdg.mint(predicted, 5e6);
        address v = factory.createVault(r, p);
        assertEq(v.balance, 1 ether);
        assertEq(StoqVault(payable(v)).root(), r);
    }

    function test_duplicateCreateReverts() public {
        bytes32 r = ks.root();
        bytes32 p = ks.pubSeed();
        vm.expectRevert();
        factory.createVault(r, p);
    }

    function test_zeroKeyRejected() public {
        vm.expectRevert(StoqVault.InvalidKey.selector);
        factory.createVault(bytes32(0), bytes32(uint256(1)));
    }

    // ---------------------------------------------------------------- fee params + timelock
    function test_feeCapInCode() public {
        vm.prank(owner);
        vm.expectRevert(StoqVaultFactory.FeeTooHigh.selector);
        factory.proposeParams(51, treasury, address(0));
        vm.expectRevert(StoqVaultFactory.FeeTooHigh.selector);
        new StoqVaultFactory(owner, 51, treasury);
    }

    function test_onlyOwnerProposes() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        factory.proposeParams(10, treasury, address(0));
    }

    function test_sevenDayTimelock() public {
        vm.prank(owner);
        factory.proposeParams(50, treasury, address(0));
        vm.expectRevert(StoqVaultFactory.TooEarly.selector);
        factory.applyParams();
        vm.warp(block.timestamp + 7 days - 1);
        vm.expectRevert(StoqVaultFactory.TooEarly.selector);
        factory.applyParams();
        vm.warp(block.timestamp + 1);
        factory.applyParams(); // anyone
        assertEq(factory.feeBps(), 50);
        vm.expectRevert(StoqVaultFactory.NoProposal.selector);
        factory.applyParams();
    }

    function test_cancelProposal() public {
        vm.startPrank(owner);
        factory.proposeParams(50, treasury, address(0));
        factory.cancelParams();
        vm.stopPrank();
        vm.warp(block.timestamp + 8 days);
        vm.expectRevert(StoqVaultFactory.NoProposal.selector);
        factory.applyParams();
    }

    function _setFee(uint256 bps, address rec, address disc) internal {
        vm.prank(owner);
        factory.proposeParams(bps, rec, disc);
        vm.warp(block.timestamp + 7 days);
        factory.applyParams();
    }

    function test_feeDeductedFromAmount() public {
        _setFee(50, treasury, address(0));
        _withdraw(address(usdg), alice, 1000e6);
        assertEq(usdg.balanceOf(treasury), 5e6);
        assertEq(usdg.balanceOf(alice), 995e6);
        _withdraw(address(0), alice, 10 ether);
        assertEq(treasury.balance, 0.05 ether);
        assertEq(alice.balance, 9.95 ether);
    }

    function test_feeDiscount() public {
        MockDiscount d = new MockDiscount();
        d.set(5000, 0); // 50 % discount
        _setFee(40, treasury, address(d));
        assertEq(factory.feeBpsFor(address(vault)), 20);
        d.set(20000, 0); // capped at 100 %
        assertEq(factory.feeBpsFor(address(vault)), 0);
    }

    function test_brokenDiscountNeverBlocks() public {
        MockDiscount d = new MockDiscount();
        _setFee(40, treasury, address(d));
        for (uint8 mode = 1; mode <= 3; ++mode) {
            d.set(0, mode);
            assertEq(factory.feeBpsFor(address(vault)), 40);
            _withdraw(address(usdg), alice, 1e6);
        }
    }

    function test_revertingFeeRecipientCannotBlockWithdrawals() public {
        _setFee(50, address(new RevertingReceiver()), address(0));
        _withdraw(address(0), alice, 1 ether);
        assertEq(alice.balance, 1 ether); // fee skipped, user gets everything
    }

    function test_gasBurningFeeRecipientCannotBlockWithdrawals() public {
        _setFee(50, address(new GasBurner()), address(0));
        _withdraw(address(0), alice, 1 ether);
        assertEq(alice.balance, 1 ether);
    }

    function test_tokenBlockingFeeRecipientSkipsFee() public {
        FalseToken t = new FalseToken();
        t.mint(address(vault), 1000);
        _setFee(50, treasury, address(0));
        // token refuses (returns false) for every transfer: withdrawal reverts as a whole, nothing lost
        t.setFail(true);
        uint256 dl = block.timestamp + 1;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(t), alice, 1000, address(0), 0, dl));
        vm.expectRevert();
        vault.withdraw(address(t), alice, 1000, address(0), 0, dl, sig);
    }

    function test_ownerHasNoPowerOverFunds() public {
        // The factory exposes no function that touches vault balances; the vault has no owner.
        // Here we assert the owner cannot call vault functions in any privileged way.
        vm.startPrank(owner);
        vm.expectRevert(StoqVault.NotFactory.selector);
        vault.initialize(bytes32(uint256(1)), bytes32(uint256(1)));
        vm.expectRevert(StoqVault.InvalidSignature.selector);
        vault.withdraw(address(0), owner, 1 ether, address(0), 0, block.timestamp, new bytes(2468));
        vm.stopPrank();
    }
}

contract ReturnBomb {
    receive() external payable {
        assembly { return(0, 1000000) }
    }
}

contract ReturnBombTest is VaultBase {
    function test_returnBombFeeRecipientHarmless() public {
        address bomb = address(new ReturnBomb());
        vm.prank(owner);
        factory.proposeParams(50, bomb, address(0));
        vm.warp(block.timestamp + 7 days);
        factory.applyParams();
        uint256 g = gasleft();
        _withdraw(address(0), alice, 1 ether);
        assertLt(g - gasleft(), 3_000_000);
        assertEq(alice.balance, 1 ether); // bomb runs out of its 50k gas cap -> fee skipped, user unaffected
    }
}
