// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {WotsVerifier} from "../../src/libraries/WotsVerifier.sol";

contract VerifierHarness {
    function verify(bytes32 root, bytes32 pubSeed, bytes32 message, bytes calldata sig) external pure returns (bool, uint256) {
        return WotsVerifier.verify(root, pubSeed, message, sig);
    }

    /// @dev Gas of the library call alone (no call / calldata overhead).
    function measure(bytes32 root, bytes32 pubSeed, bytes32 message, bytes calldata sig) external view returns (uint256 g, bool ok) {
        g = gasleft();
        (ok,) = WotsVerifier.verify(root, pubSeed, message, sig);
        g -= gasleft();
    }
}
