// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";
import {EmergencyMigrationRegistry} from "../src/EmergencyMigrationRegistry.sol";
import {MockUSDG} from "./mocks/MockUSDG.sol";

/// @notice Stage 5 testnet deployment. DO NOT RUN without explicit permission from the project owner.
///
/// Env (from contracts/.env, never committed):
///   PRIVATE_KEY      deployer key (testnet only, separate from relayer key)
///   OWNER            factory/registry owner (a Safe on testnet too, if available)
///   FEE_RECIPIENT    protocol fee recipient (fee starts at 0 on testnet)
///   USDG             optional: real USDG address. Empty -> MockUSDG is deployed.
///   EXPECTED_CHAIN_ID  must equal block.chainid (guards against the wrong RPC)
///
/// Run (simulation only, no broadcast):
///   forge script script/DeployTestnet.s.sol --rpc-url $RPC_URL
/// Broadcast + verify (ONLY after permission):
///   forge script script/DeployTestnet.s.sol --rpc-url $RPC_URL --broadcast --verify \
///     --verifier blockscout --verifier-url $EXPLORER_API
contract DeployTestnet is Script {
    error WrongChain(uint256 expected, uint256 actual);

    function run() external returns (StoqVaultFactory factory, EmergencyMigrationRegistry registry, address usdg) {
        uint256 expected = vm.envUint("EXPECTED_CHAIN_ID");
        if (block.chainid != expected) revert WrongChain(expected, block.chainid);
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address owner = vm.envAddress("OWNER");
        address feeRecipient = vm.envOr("FEE_RECIPIENT", owner);
        usdg = vm.envOr("USDG", address(0));

        vm.startBroadcast(pk);
        if (usdg == address(0)) usdg = address(new MockUSDG());
        factory = new StoqVaultFactory(owner, 0, feeRecipient);
        registry = new EmergencyMigrationRegistry(owner, factory);
        vm.stopBroadcast();

        console2.log("chainId ", block.chainid);
        console2.log("factory ", address(factory));
        console2.log("registry", address(registry));
        console2.log("usdg    ", usdg);
        console2.log("owner   ", owner);
    }
}
