// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {DeployMainnet} from "../script/DeployMainnet.s.sol";
import {DeployTestnet} from "../script/DeployTestnet.s.sol";
import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";
import {EmergencyMigrationRegistry} from "../src/EmergencyMigrationRegistry.sol";

contract DeployScriptsTest is Test {
    function test_mainnetOwnershipGoesToTimelockOnly() public {
        (address deployer, uint256 pk) = makeAddrAndKey("deployer");
        address safe = makeAddr("safe");
        DeployMainnet s = new DeployMainnet();
        (TimelockController tl, StoqVaultFactory f, EmergencyMigrationRegistry r) = s.deploy(pk, safe, 2 days, 10, safe);
        assertEq(f.owner(), address(tl));
        assertEq(r.owner(), address(tl));
        assertEq(f.feeBps(), 10);
        assertTrue(tl.hasRole(tl.PROPOSER_ROLE(), safe));
        assertTrue(tl.hasRole(tl.CANCELLER_ROLE(), safe));
        assertTrue(tl.hasRole(tl.EXECUTOR_ROLE(), safe));
        assertFalse(tl.hasRole(tl.DEFAULT_ADMIN_ROLE(), deployer));
        assertFalse(tl.hasRole(tl.PROPOSER_ROLE(), deployer));
        assertFalse(tl.hasRole(tl.DEFAULT_ADMIN_ROLE(), address(s)));
        assertEq(tl.getMinDelay(), 2 days);
    }

    function test_mainnetRefusesWithoutConfirmation() public {
        DeployMainnet s = new DeployMainnet();
        vm.expectRevert(DeployMainnet.NotConfirmed.selector);
        s.run();
    }

    function test_mainnetRefusesFeeAboveCap() public {
        (, uint256 pk) = makeAddrAndKey("deployer");
        DeployMainnet s = new DeployMainnet();
        vm.expectRevert(StoqVaultFactory.FeeTooHigh.selector);
        s.deploy(pk, makeAddr("safe"), 2 days, 51, address(1));
    }

    function test_testnetDeploysMockUsdgAndChecksChain() public {
        (, uint256 pk) = makeAddrAndKey("deployer");
        vm.setEnv("PRIVATE_KEY", vm.toString(pk));
        vm.setEnv("OWNER", vm.toString(makeAddr("owner")));
        vm.setEnv("EXPECTED_CHAIN_ID", vm.toString(block.chainid + 1));
        DeployTestnet s = new DeployTestnet();
        vm.expectRevert(abi.encodeWithSelector(DeployTestnet.WrongChain.selector, block.chainid + 1, block.chainid));
        s.run();
        vm.setEnv("EXPECTED_CHAIN_ID", vm.toString(block.chainid));
        (StoqVaultFactory f, EmergencyMigrationRegistry r, address usdg) = s.run();
        assertEq(f.owner(), makeAddr("owner"));
        assertEq(address(r.factory()), address(f));
        assertGt(usdg.code.length, 0);
        assertEq(f.feeBps(), 0);
    }
}
