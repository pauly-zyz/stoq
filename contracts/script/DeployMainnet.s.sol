// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";
import {EmergencyMigrationRegistry} from "../src/EmergencyMigrationRegistry.sol";

interface ISafeProxyFactory {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce) external returns (address);
}

interface ISafe {
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
}

/// @notice Stage 12 mainnet deployment script. NOT TO BE RUN until: external audit done,
///         LAUNCH_CHECKLIST.md complete, and explicit written permission from the project owner.
///
/// Ownership goes straight to a TimelockController whose only proposer/canceller is the Safe
/// and which has NO admin. No EOA (including the deployer) holds any role after this script.
/// On top of that the factory enforces its own hard-coded 7-day parameter delay and 0.5% fee cap.
///
/// Env: PRIVATE_KEY, SAFE (Safe multisig address, must have code), TIMELOCK_DELAY (seconds, >= 2 days),
///      FEE_BPS (<= 50), FEE_RECIPIENT, EXPECTED_CHAIN_ID, CONFIRM ("I_HAVE_WRITTEN_PERMISSION").
///      If SAFE is empty, a Safe v1.4.1 (canonical deployment) is created from SAFE_OWNERS (comma-separated)
///      and SAFE_THRESHOLD (>= 2 when there are >= 2 owners).
contract DeployMainnet is Script {
    error WrongChain(uint256 expected, uint256 actual);
    error SafeHasNoCode();
    error DelayTooShort();
    error NotConfirmed();
    error BadSafeConfig();

    // Canonical Safe v1.4.1 deployments (verified to have code on Robinhood Chain 4663).
    address internal constant SAFE_PROXY_FACTORY = 0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67;
    address internal constant SAFE_L2_SINGLETON = 0x29fcB43b46531BcA003ddC8FCB67FFE91900C762;
    address internal constant SAFE_FALLBACK_HANDLER = 0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99;

    function run() external returns (TimelockController timelock, StoqVaultFactory factory, EmergencyMigrationRegistry registry) {
        if (keccak256(bytes(vm.envOr("CONFIRM", string("")))) != keccak256("I_HAVE_WRITTEN_PERMISSION")) revert NotConfirmed();
        uint256 expected = vm.envUint("EXPECTED_CHAIN_ID");
        if (block.chainid != expected) revert WrongChain(expected, block.chainid);
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address safe = vm.envOr("SAFE", address(0));
        if (safe == address(0)) {
            address[] memory owners = vm.envAddress("SAFE_OWNERS", ",");
            safe = createSafe(pk, owners, vm.envUint("SAFE_THRESHOLD"));
            console2.log("safe    ", safe, "(created)");
        }
        if (safe.code.length == 0) revert SafeHasNoCode();
        uint256 delay = vm.envUint("TIMELOCK_DELAY");
        if (delay < 2 days) revert DelayTooShort();

        (timelock, factory, registry) = deploy(pk, safe, delay, vm.envUint("FEE_BPS"), vm.envOr("FEE_RECIPIENT", safe));

        console2.log("timelock", address(timelock));
        console2.log("factory ", address(factory));
        console2.log("registry", address(registry));
    }

    function createSafe(uint256 pk, address[] memory owners, uint256 threshold) public returns (address safe) {
        if (owners.length == 0 || threshold == 0 || threshold > owners.length) revert BadSafeConfig();
        if (owners.length >= 2 && threshold < 2) revert BadSafeConfig(); // no single-key control
        bytes memory init = abi.encodeWithSignature(
            "setup(address[],uint256,address,bytes,address,address,uint256,address)",
            owners, threshold, address(0), "", SAFE_FALLBACK_HANDLER, address(0), 0, address(0)
        );
        vm.startBroadcast(pk);
        safe = ISafeProxyFactory(SAFE_PROXY_FACTORY).createProxyWithNonce(SAFE_L2_SINGLETON, init, uint256(keccak256("stoq.safe.v1")));
        vm.stopBroadcast();
        if (ISafe(safe).getThreshold() != threshold) revert BadSafeConfig();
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
