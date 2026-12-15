// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VaultBase} from "./utils/VaultBase.sol";
import {EmergencyMigrationRegistry} from "../src/EmergencyMigrationRegistry.sol";
import {TestKeySet} from "./utils/WotsRef.sol";

contract EmergencyRegistryTest is VaultBase {
    EmergencyMigrationRegistry reg;
    TestKeySet rk; // registry key set of alice
    address attacker = makeAddr("attacker");

    function setUp() public override {
        super.setUp();
        reg = new EmergencyMigrationRegistry(owner, factory);
        rk = new TestKeySet(keccak256("reg-sk"), keccak256("reg-ps"), 8);
        usdg.mint(alice, 1000e6);
        vm.startPrank(alice);
        reg.commit(keccak256(abi.encode(rk.root(), rk.pubSeed())));
        usdg.approve(address(reg), type(uint256).max);
        vm.stopPrank();
    }

    function _activate() internal {
        vm.prank(owner);
        reg.scheduleEmergency();
        vm.warp(block.timestamp + 2 days);
        reg.activateEmergency();
    }

    function _sig(uint256 leaf, address account, uint256 amount, address dest, uint256 dl) internal view returns (bytes memory) {
        bytes32 m = reg.messageFor(account, reg.migratePayload(account, address(usdg), amount, dest, dl));
        return rk.sign(leaf, m);
    }

    function test_migrateAfterEmergency() public {
        _activate();
        uint256 dl = block.timestamp + 1 hours;
        bytes32 r = rk.root();
        bytes32 p = rk.pubSeed();
        bytes memory sig = _sig(0, alice, 600e6, address(vault), dl);
        vm.prank(relayer); // anyone can submit
        reg.migrate(alice, address(usdg), 600e6, address(vault), dl, r, p, sig);
        assertEq(usdg.balanceOf(alice), 400e6);
        assertEq(usdg.balanceOf(address(vault)), 1_000_000e6 + 600e6);
        assertEq(reg.nonces(alice), 1);
        assertTrue(reg.isLeafUsed(alice, 0));
    }

    function test_notActive() public {
        uint256 dl = block.timestamp + 1 hours;
        bytes32 r = rk.root();
        bytes32 p = rk.pubSeed();
        bytes memory sig = _sig(0, alice, 1, address(vault), dl);
        vm.expectRevert(EmergencyMigrationRegistry.NotActive.selector);
        reg.migrate(alice, address(usdg), 1, address(vault), dl, r, p, sig);
    }

    function test_commitsClosedOnceScheduled() public {
        vm.prank(owner);
        reg.scheduleEmergency();
        vm.prank(attacker);
        vm.expectRevert(EmergencyMigrationRegistry.CommitsClosed.selector);
        reg.commit(keccak256("attacker key"));
        // alice cannot change her commitment either (ECDSA may be broken now)
        vm.prank(alice);
        vm.expectRevert(EmergencyMigrationRegistry.CommitsClosed.selector);
        reg.commit(keccak256("x"));
        // cancelling reopens
        vm.prank(owner);
        reg.cancelEmergency();
        vm.prank(attacker);
        reg.commit(keccak256("attacker key"));
    }

    function test_timelockOnActivation() public {
        vm.prank(owner);
        reg.scheduleEmergency();
        vm.warp(block.timestamp + 2 days - 1);
        vm.expectRevert(EmergencyMigrationRegistry.TooEarly.selector);
        reg.activateEmergency();
        vm.expectRevert();
        vm.prank(attacker);
        reg.scheduleEmergency();
    }

    function test_attacker_cannotMigrateWithoutPqKey() public {
        _activate();
        TestKeySet evil = new TestKeySet(keccak256("evil"), keccak256("evilps"), 2);
        uint256 dl = block.timestamp + 1 hours;
        bytes32 er = evil.root();
        bytes32 ep = evil.pubSeed();
        bytes memory sig = evil.sign(0, reg.messageFor(alice, reg.migratePayload(alice, address(usdg), 1000e6, address(vault), dl)));
        vm.expectRevert(EmergencyMigrationRegistry.BadCommitment.selector);
        reg.migrate(alice, address(usdg), 1000e6, address(vault), dl, er, ep, sig);
    }

    function test_attacker_cannotRedirectOrTamper() public {
        _activate();
        uint256 dl = block.timestamp + 1 hours;
        bytes32 r = rk.root();
        bytes32 p = rk.pubSeed();
        bytes memory sig = _sig(0, alice, 600e6, address(vault), dl);
        vm.expectRevert(EmergencyMigrationRegistry.NotAVault.selector);
        reg.migrate(alice, address(usdg), 600e6, attacker, dl, r, p, sig);
        address otherVault = factory.createVault(ks2.root(), ks2.pubSeed());
        vm.expectRevert(EmergencyMigrationRegistry.InvalidSignature.selector);
        reg.migrate(alice, address(usdg), 600e6, otherVault, dl, r, p, sig);
        vm.expectRevert(EmergencyMigrationRegistry.InvalidSignature.selector);
        reg.migrate(alice, address(usdg), 1000e6, address(vault), dl, r, p, sig);
    }

    function test_replayAndLeafReuse() public {
        _activate();
        uint256 dl = block.timestamp + 1 hours;
        bytes32 r = rk.root();
        bytes32 p = rk.pubSeed();
        bytes memory sig = _sig(0, alice, 100e6, address(vault), dl);
        reg.migrate(alice, address(usdg), 100e6, address(vault), dl, r, p, sig);
        vm.expectRevert(EmergencyMigrationRegistry.InvalidSignature.selector);
        reg.migrate(alice, address(usdg), 100e6, address(vault), dl, r, p, sig);
        bytes memory reuse = _sig(0, alice, 100e6, address(vault), dl);
        vm.expectRevert(abi.encodeWithSelector(EmergencyMigrationRegistry.LeafAlreadyUsed.selector, 0));
        reg.migrate(alice, address(usdg), 100e6, address(vault), dl, r, p, reuse);
    }

    function test_ownerCannotMoveTokens() public {
        _activate();
        // there is no function for the owner to move funds; ownership only governs the switch
        vm.startPrank(owner);
        vm.expectRevert(EmergencyMigrationRegistry.NotScheduled.selector);
        reg.cancelEmergency(); // cannot even deactivate once active
        vm.stopPrank();
        assertTrue(reg.emergencyActive());
    }
}
