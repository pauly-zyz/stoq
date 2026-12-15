// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {VaultBase} from "./utils/VaultBase.sol";
import {MockDiscount, MockERC20} from "./utils/Mocks.sol";
import {StoqVault} from "../src/StoqVault.sol";
import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";
import {EmergencyMigrationRegistry} from "../src/EmergencyMigrationRegistry.sol";
import {StoqToken} from "../src/StoqToken.sol";
import {StoqStaking} from "../src/StoqStaking.sol";
import {FeeSplitter, IStakingRewards} from "../src/FeeSplitter.sol";
import {IStoqFactory} from "../src/interfaces/IStoqFactory.sol";

/// @notice A hostile/broken factory, used to prove the vault never trusts fee data blindly.
contract HostileFactory {
    address public immutable implementation;
    uint8 public mode; // 0: bps = 10_000 (above cap), 1: feeBpsFor reverts, 2: feeRecipient reverts
    address public recipient;

    constructor(address recipient_) {
        implementation = address(new StoqVault(address(this)));
        recipient = recipient_;
    }

    function setMode(uint8 m) external {
        mode = m;
    }

    function create(bytes32 root, bytes32 pubSeed) external returns (address v) {
        v = Clones.clone(implementation);
        StoqVault(payable(v)).initialize(root, pubSeed);
    }

    function feeBpsFor(address) external view returns (uint256) {
        if (mode == 1) revert("broken");
        return 10_000;
    }

    function feeRecipient() external view returns (address) {
        if (mode == 2) revert("broken");
        return recipient;
    }
}

contract VaultFeeEdgeTest is VaultBase {
    HostileFactory hf;
    StoqVault hv;

    function setUp() public override {
        super.setUp();
        hf = new HostileFactory(treasury);
        hv = StoqVault(payable(hf.create(ks2.root(), ks2.pubSeed())));
        vm.deal(address(hv), 10 ether);
    }

    function _hwithdraw(uint256 leaf, uint256 amount) internal {
        uint256 dl = block.timestamp + 1 hours;
        bytes32 m = _msg(hv, hv.WITHDRAW(), _wp(address(0), alice, amount, address(0), 0, dl));
        bytes memory sig = ks2.sign(leaf, m);
        hv.withdraw(address(0), alice, amount, address(0), 0, dl, sig);
    }

    function test_feeAboveCapIsClampedTo50bps() public {
        _hwithdraw(0, 1 ether);
        assertEq(treasury.balance, 0.005 ether);
        assertEq(alice.balance, 0.995 ether);
    }

    function test_revertingFeeBpsMeansNoFee() public {
        hf.setMode(1);
        _hwithdraw(0, 1 ether);
        assertEq(alice.balance, 1 ether);
        assertEq(treasury.balance, 0);
    }

    function test_revertingFeeRecipientMeansNoFee() public {
        hf.setMode(2);
        _hwithdraw(0, 1 ether);
        assertEq(alice.balance, 1 ether);
    }

    function test_zeroRecipientMeansNoFee() public {
        StoqVaultFactory f = new StoqVaultFactory(owner, 50, address(0));
        StoqVault v = StoqVault(payable(f.createVault(ks2.root(), ks2.pubSeed())));
        vm.deal(address(v), 1 ether);
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = ks2.sign(1, _msg(v, v.WITHDRAW(), _wp(address(0), alice, 1 ether, address(0), 0, dl)));
        v.withdraw(address(0), alice, 1 ether, address(0), 0, dl, sig);
        assertEq(alice.balance, 1 ether);
    }

    function test_queueSetDelayAboveMaxReverts() public {
        uint256 tooLong = vault.MAX_DELAY() + 1;
        bytes memory sig = _signNext(vault.QUEUE(), keccak256(abi.encode(vault.SET_DELAY(), keccak256(abi.encode(tooLong)))));
        vm.expectRevert(StoqVault.DelayTooLong.selector);
        vault.queueSetDelay(tooLong, sig);
    }

    function test_queueWithdrawExpiredAndZeroRecipient() public {
        uint256 dl = block.timestamp - 1;
        vm.expectRevert(StoqVault.Expired.selector);
        vault.queueWithdraw(address(0), alice, 1, address(0), 0, dl, "");
        dl = block.timestamp + 1;
        vm.expectRevert(StoqVault.ZeroAddress.selector);
        vault.queueWithdraw(address(0), address(0), 1, address(0), 0, dl, "");
    }
}

contract FactoryEdgeTest is VaultBase {
    function test_discountClampedAt100Percent() public {
        MockDiscount d = new MockDiscount();
        d.set(20_000, 0);
        vm.prank(owner);
        factory.proposeParams(50, treasury, address(d));
        vm.warp(block.timestamp + 7 days);
        factory.applyParams();
        assertEq(factory.feeBpsFor(address(vault)), 0);
        d.set(5000, 0);
        assertEq(factory.feeBpsFor(address(vault)), 25);
        d.set(5000, 1);
        assertEq(factory.feeBpsFor(address(vault)), 50); // broken source: no discount
    }

    function test_paramErrors() public {
        vm.startPrank(owner);
        vm.expectRevert(StoqVaultFactory.FeeTooHigh.selector);
        factory.proposeParams(51, treasury, address(0));
        vm.expectRevert(StoqVaultFactory.NoProposal.selector);
        factory.applyParams();
        factory.proposeParams(10, treasury, address(0));
        vm.expectRevert(StoqVaultFactory.TooEarly.selector);
        factory.applyParams();
        factory.cancelParams();
        assertEq(factory.proposedEta(), 0);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", address(this)));
        factory.proposeParams(10, treasury, address(0));
    }

    function test_constructorFeeCap() public {
        vm.expectRevert(StoqVaultFactory.FeeTooHigh.selector);
        new StoqVaultFactory(owner, 51, treasury);
    }

    function test_renounceFreezesParams() public {
        vm.prank(owner);
        factory.renounceOwnership();
        assertEq(factory.owner(), address(0));
        vm.prank(owner);
        vm.expectRevert();
        factory.proposeParams(1, treasury, address(0));
    }
}

contract RegistryEdgeTest is VaultBase {
    EmergencyMigrationRegistry reg;

    function setUp() public override {
        super.setUp();
        reg = new EmergencyMigrationRegistry(owner, IStoqFactory(address(factory)));
    }

    function test_commitAndScheduleErrors() public {
        vm.expectRevert(EmergencyMigrationRegistry.BadCommitment.selector);
        reg.commit(bytes32(0));
        vm.expectRevert(EmergencyMigrationRegistry.NotScheduled.selector);
        reg.activateEmergency();
        vm.startPrank(owner);
        reg.scheduleEmergency();
        vm.expectRevert(EmergencyMigrationRegistry.AlreadyScheduled.selector);
        reg.scheduleEmergency();
        vm.stopPrank();
        vm.expectRevert(EmergencyMigrationRegistry.TooEarly.selector);
        reg.activateEmergency();
        vm.warp(block.timestamp + reg.EMERGENCY_DELAY());
        reg.activateEmergency();
        vm.expectRevert(EmergencyMigrationRegistry.NotScheduled.selector);
        reg.activateEmergency();
        vm.prank(owner);
        vm.expectRevert(EmergencyMigrationRegistry.AlreadyScheduled.selector);
        reg.scheduleEmergency();
        assertTrue(reg.isLeafUsed(alice, 1024));
        assertFalse(reg.isLeafUsed(alice, 0));
    }

    function test_migrateErrors() public {
        bytes32 r = ks2.root();
        bytes32 p = ks2.pubSeed();
        vm.expectRevert(EmergencyMigrationRegistry.NotActive.selector);
        reg.migrate(alice, address(usdg), 1, address(vault), block.timestamp, r, p, "");
        vm.prank(alice);
        reg.commit(keccak256(abi.encode(r, p)));
        vm.prank(owner);
        reg.scheduleEmergency();
        vm.warp(block.timestamp + reg.EMERGENCY_DELAY());
        reg.activateEmergency();
        uint256 past = block.timestamp - 1;
        vm.expectRevert(EmergencyMigrationRegistry.Expired.selector);
        reg.migrate(alice, address(usdg), 1, address(vault), past, r, p, "");
        vm.expectRevert(EmergencyMigrationRegistry.BadCommitment.selector);
        reg.migrate(bob(), address(usdg), 1, address(vault), block.timestamp, r, p, "");
        vm.expectRevert(EmergencyMigrationRegistry.NotAVault.selector);
        reg.migrate(alice, address(usdg), 1, alice, block.timestamp, r, p, "");
    }

    function bob() internal returns (address) {
        return makeAddr("bob");
    }
}

contract StakingEdgeTest is VaultBase {
    StoqToken stoq;
    StoqStaking staking;

    function setUp() public override {
        super.setUp();
        stoq = new StoqToken(alice);
        staking = new StoqStaking(stoq);
        vm.prank(alice);
        stoq.approve(address(staking), type(uint256).max);
    }

    function test_stakingErrors() public {
        vm.startPrank(alice);
        vm.expectRevert(StoqStaking.ZeroAmount.selector);
        staking.stake(0, address(vault));
        vm.expectRevert(StoqStaking.ZeroAmount.selector);
        staking.requestUnstake(0);
        vm.expectRevert(StoqStaking.Insufficient.selector);
        staking.requestUnstake(1);
        vm.expectRevert(StoqStaking.ZeroAmount.selector);
        staking.withdraw();
        staking.stake(10e18, address(vault));
        staking.requestUnstake(5e18);
        vm.expectRevert(StoqStaking.CoolingDown.selector);
        staking.withdraw();
        vm.stopPrank();
    }

    function test_rewardErrorsAndLimits() public {
        vm.deal(address(this), 1 ether);
        vm.expectRevert(StoqStaking.EthMismatch.selector);
        staking.notifyReward{value: 1}(address(0), 2);
        vm.expectRevert(StoqStaking.EthMismatch.selector);
        staking.notifyReward{value: 1}(address(usdg), 0);
        staking.notifyReward(address(0), 0); // no-op
        assertEq(staking.rewardTokenCount(), 0);
        for (uint256 i; i < 16; i++) {
            MockERC20 t = new MockERC20("T", "T", 18);
            t.mint(address(this), 1);
            t.approve(address(staking), 1);
            staking.notifyReward(address(t), 1);
        }
        assertEq(staking.rewardTokenCount(), 16);
        MockERC20 t17 = new MockERC20("T", "T", 18);
        t17.mint(address(this), 1);
        t17.approve(address(staking), 1);
        vm.expectRevert(StoqStaking.TooManyRewardTokens.selector);
        staking.notifyReward(address(t17), 1);
        vm.prank(alice);
        staking.claim(address(0)); // nothing accrued: no-op
    }
}

contract SplitterEdgeTest is VaultBase {
    function test_badShareAndTreasuryRevert() public {
        vm.expectRevert(FeeSplitter.BadShare.selector);
        new FeeSplitter(IStakingRewards(address(1)), treasury, 10_001);
        FeeSplitter s = new FeeSplitter(IStakingRewards(address(1)), address(this), 0);
        vm.deal(address(s), 1 ether);
        vm.expectRevert(bytes("treasury"));
        s.distribute(address(0)); // this contract has no receive()
        s.distribute(address(usdg)); // zero token balance: no-op
    }
}
