// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @title StoqToken ($STOQ)
/// @notice Fixed supply, minted once at deployment. No mint function, no owner,
///         no transfer tax, no pause, no blacklist.
contract StoqToken is ERC20, ERC20Permit {
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000e18;

    constructor(address recipient) ERC20("Stoq", "STOQ") ERC20Permit("Stoq") {
        _mint(recipient, TOTAL_SUPPLY);
    }
}
