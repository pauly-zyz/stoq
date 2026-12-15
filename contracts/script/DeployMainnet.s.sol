// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";
import {EmergencyMigrationRegistry} from "../src/EmergencyMigrationRegistry.sol";

/// @notice Stage 12 mainnet deployment script. NOT TO BE RUN until: external audit done,
///         LAUNCH_CHECKLIST.md complete, and explicit written permission from the project owner.
///
/// Ownership goes straight to a TimelockController whose only proposer/canceller is the Safe
/// and which has NO admin. No EOA (including the deployer) holds any role after this script.
/// On top of that the factory enforces its own hard-coded 7-day parameter delay and 0.5% fee cap.
///
/// Env: PRIVATE_KEY, SAFE (Safe multisig address, must have code), TIMELOCK_DELAY (seconds, >= 2 days),
///      FEE_BPS (<= 50), FEE_RECIPIENT, EXPECTED_CHAIN_ID, CONFIRM ("I_HAVE_WRITTEN_PERMISSION").
contract DeployMainnet is Script {
    error WrongChain(uint256 expected, uint256 actual);
    error SafeHasNoCode();
    error DelayTooShort();
    error NotConfirmed();

    function run() external returns (TimelockController timelock, StoqVaultFactory factory, EmergencyMigrationRegistry registry) {
        if (keccak256(bytes(vm.envOr("CONFIRM", string("")))) != keccak256("I_HAVE_WRITTEN_PERMISSION")) revert NotConfirmed();
        uint256 expected = vm.envUint("EXPECTED_CHAIN_ID");
        if (block.chainid != expected) revert WrongChain(expected, block.chainid);
        address safe = vm.envAddress("SAFE");
        if (safe.code.length == 0) revert SafeHasNoCode();
        uint256 delay = vm.envUint("TIMELOCK_DELAY");
        if (delay < 2 days) revert DelayTooShort();

        (timelock, factory, registry) = deploy(vm.envUint("PRIVATE_KEY"), safe, delay, vm.envUint("FEE_BPS"), vm.envAddress("FEE_RECIPIENT"));

        console2.log("timelock", address(timelock));
        console2.log("factory ", address(factory));
        console2.log("registry", address(registry));
    }

    /// @dev Split out so tests can exercise it without the env guards.
    function deploy(uint256 pk, address safe, uint256 delay, uint256 feeBps, address feeRecipient)
        public
        returns (TimelockController timelock, StoqVaultFactory factory, EmergencyMigrationRegistry registry)
    {
        address[] memory proposers = new address[](1);
        proposers[0] = safe;
        address[] memory executors = new address[](1);
        executors[0] = safe;
        vm.startBroadcast(pk);
        timelock = new TimelockController(delay, proposers, executors, address(0));
        factory = new StoqVaultFactory(address(timelock), feeBps, feeRecipient);
        registry = new EmergencyMigrationRegistry(address(timelock), factory);
        vm.stopBroadcast();
    }
}
