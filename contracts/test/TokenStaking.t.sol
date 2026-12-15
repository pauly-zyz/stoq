// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VaultBase} from "./utils/VaultBase.sol";
import {StoqToken} from "../src/StoqToken.sol";
import {StoqStaking} from "../src/StoqStaking.sol";
import {FeeSplitter, IStakingRewards} from "../src/FeeSplitter.sol";

contract TokenStakingTest is VaultBase {
    StoqToken stoq;
    StoqStaking staking;
    FeeSplitter splitter;
    address bob = makeAddr("bob");

    function setUp() public override {
        super.setUp();
        stoq = new StoqToken(treasury);
        staking = new StoqStaking(stoq);
        splitter = new FeeSplitter(IStakingRewards(address(staking)), treasury, 3000);
        vm.startPrank(treasury);
        stoq.transfer(alice, 200_000e18);
        stoq.transfer(bob, 200_000e18);
        vm.stopPrank();
        vm.prank(alice);
        stoq.approve(address(staking), type(uint256).max);
        vm.prank(bob);
        stoq.approve(address(staking), type(uint256).max);
    }

    function test_fixedSupplyNoMint() public view {
        assertEq(stoq.totalSupply(), 1_000_000_000e18);
        assertEq(stoq.balanceOf(treasury), 1_000_000_000e18 - 400_000e18);
        // no mint/owner selectors exist
        (bool ok,) = address(stoq).staticcall(abi.encodeWithSignature("owner()"));
        assertFalse(ok);
    }

    function test_noTransferTax() public {
        vm.prank(alice);
        stoq.transfer(bob, 1000e18);
        assertEq(stoq.balanceOf(bob), 201_000e18);
    }

    function test_tiers() public {
        vm.prank(alice);
        staking.stake(999e18, address(vault));
        assertEq(staking.feeDiscountBps(address(vault)), 0);
        vm.prank(alice);
        staking.stake(1e18, address(vault));
        assertEq(staking.feeDiscountBps(address(vault)), 1000);
        vm.prank(bob);
        staking.stake(9_000e18, address(vault)); // stakes add up per vault
        assertEq(staking.feeDiscountBps(address(vault)), 2500);
        vm.prank(bob);
        staking.stake(90_000e18, address(vault));
        assertEq(staking.feeDiscountBps(address(vault)), 5000);
    }

    function test_cooldown() public {
        vm.startPrank(alice);
        staking.stake(10_000e18, address(vault));
        staking.requestUnstake(10_000e18);
        assertEq(staking.feeDiscountBps(address(vault)), 0); // stops counting immediately
        vm.expectRevert(StoqStaking.CoolingDown.selector);
        staking.withdraw();
        vm.warp(block.timestamp + 7 days);
        staking.withdraw();
        vm.stopPrank();
        assertEq(stoq.balanceOf(alice), 200_000e18);
    }

    function test_setVaultMovesDiscount() public {
        address v2 = makeAddr("v2");
        vm.startPrank(alice);
        staking.stake(10_000e18, address(vault));
        staking.setVault(v2);
        vm.stopPrank();
        assertEq(staking.feeDiscountBps(address(vault)), 0);
        assertEq(staking.feeDiscountBps(v2), 2500);
    }

    function test_rewardPerToken() public {
        vm.prank(alice);
        staking.stake(1_000e18, address(vault));
        vm.prank(bob);
        staking.stake(3_000e18, address(vault));
        vm.deal(address(this), 4 ether);
        staking.notifyReward{value: 4 ether}(address(0), 4 ether);
        assertEq(staking.earned(alice, address(0)), 1 ether);
        assertEq(staking.earned(bob, address(0)), 3 ether);
        vm.prank(alice);
        staking.claim(address(0));
        assertEq(alice.balance, 1 ether);
        // late joiner gets nothing from past rewards
        address carol = makeAddr("carol");
        vm.prank(treasury);
        stoq.transfer(carol, 1_000e18);
        vm.startPrank(carol);
        stoq.approve(address(staking), type(uint256).max);
        staking.stake(1_000e18, address(vault));
        vm.stopPrank();
        assertEq(staking.earned(carol, address(0)), 0);
    }

    function test_rewardsWhileNobodyStakesAreKept() public {
        vm.deal(address(this), 1 ether);
        staking.notifyReward{value: 1 ether}(address(0), 1 ether);
        vm.prank(alice);
        staking.stake(1e18, address(vault));
        staking.notifyReward(address(0), 0);
        assertEq(staking.earned(alice, address(0)), 0); // zero-amount notify returns early
        vm.deal(address(this), 1);
        staking.notifyReward{value: 1}(address(0), 1);
        assertEq(staking.earned(alice, address(0)), 1 ether + 1);
    }

    function test_fullFeeFlow_discountAndStakerShare() public {
        vm.prank(alice);
        staking.stake(100_000e18, address(vault)); // 50 % discount
        vm.prank(owner);
        factory.proposeParams(50, address(splitter), address(staking));
        vm.warp(block.timestamp + 7 days);
        factory.applyParams();
        assertEq(factory.feeBpsFor(address(vault)), 25);

        _withdraw(address(usdg), bob, 1000e6);
        assertEq(usdg.balanceOf(bob), 997.5e6); // 0.25 % fee
        assertEq(usdg.balanceOf(address(splitter)), 2.5e6);

        splitter.distribute(address(usdg));
        assertEq(usdg.balanceOf(treasury), 1.75e6);
        assertEq(staking.earned(alice, address(usdg)), 0.75e6);
        vm.prank(alice);
        staking.claim(address(usdg));
        assertEq(usdg.balanceOf(alice), 0.75e6);

        _withdraw(address(0), bob, 10 ether);
        splitter.distribute(address(0));
        assertEq(staking.earned(alice, address(0)), 0.0075 ether);
    }

    function testFuzz_rewardsNeverExceedNotified(uint96 a, uint96 b, uint96 r) public {
        a = uint96(bound(a, 1, 200_000e18));
        b = uint96(bound(b, 1, 200_000e18));
        vm.prank(alice);
        staking.stake(a, address(vault));
        vm.prank(bob);
        staking.stake(b, address(vault));
        vm.deal(address(this), r);
        staking.notifyReward{value: r}(address(0), r);
        assertLe(staking.earned(alice, address(0)) + staking.earned(bob, address(0)), r);
    }
}
