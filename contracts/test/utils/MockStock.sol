// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Mimics the restrictions of Robinhood's verified `Stock` token on Robinhood Chain
///      (implementation 0xb35490d6f9163DE4F80d88dc75c3516eb64C5aE2, beacon/registry
///      0xe10b6f6B275de231345c20D14Ab812db62151b00):
///      - no allowlist; a registry blocklist checked on sender, receiver and msg.sender
///      - a token-level pause and a registry-wide pause that stop transfers
///      - `adminBurn` that can burn from any address, including a vault
///      - a UI multiplier for corporate actions (splits): balanceOfUI = balance * multiplier / 1e18
contract MockStock is ERC20 {
    error Blocked(address account);
    error IsPaused();

    mapping(address => bool) public isBlocked;
    bool public tokenPaused;
    bool public registryPaused;
    uint256 public uiMultiplier = 1e18;
    address public immutable issuer;

    constructor(string memory n, string memory s) ERC20(n, s) {
        issuer = msg.sender;
    }

    modifier onlyIssuer() {
        require(msg.sender == issuer, "issuer");
        _;
    }

    function paused() public view returns (bool) {
        return tokenPaused || registryPaused;
    }

    function setBlocked(address a, bool b) external onlyIssuer {
        isBlocked[a] = b;
    }

    function setPaused(bool p) external onlyIssuer {
        tokenPaused = p;
    }

    function setRegistryPaused(bool p) external onlyIssuer {
        registryPaused = p;
    }

    function setMultiplier(uint256 m) external onlyIssuer {
        uiMultiplier = m;
    }

    function mint(address to, uint256 v) external onlyIssuer {
        _mint(to, v);
    }

    function adminBurn(address from, uint256 v) external onlyIssuer {
        _burn(from, v);
    }

    function balanceOfUI(address a) external view returns (uint256) {
        return balanceOf(a) * uiMultiplier / 1e18;
    }

    function _check(address a) internal view {
        if (isBlocked[a]) revert Blocked(a);
    }

    function transfer(address to, uint256 v) public override returns (bool) {
        if (paused()) revert IsPaused();
        _check(to);
        _check(msg.sender);
        return super.transfer(to, v);
    }

    function transferFrom(address from, address to, uint256 v) public override returns (bool) {
        if (paused()) revert IsPaused();
        _check(from);
        _check(to);
        _check(msg.sender);
        return super.transferFrom(from, to, v);
    }
}
