// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockERC20 is ERC20 {
    uint8 private immutable _dec;

    constructor(string memory n, string memory s, uint8 d) ERC20(n, s) {
        _dec = d;
    }

    function decimals() public view override returns (uint8) {
        return _dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice Token that returns false instead of reverting (non-standard).
contract FalseToken is MockERC20 {
    bool public fail;

    constructor() MockERC20("False", "FALSE", 18) {}

    function setFail(bool f) external {
        fail = f;
    }

    function transfer(address to, uint256 v) public override returns (bool) {
        if (fail) return false;
        return super.transfer(to, v);
    }
}

/// @notice Token without a return value (USDT-style).
contract NoReturnToken {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function transfer(address to, uint256 v) external {
        require(balanceOf[msg.sender] >= v, "bal");
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
    }
}

/// @notice Fee recipient that always reverts / burns gas.
contract RevertingReceiver {
    receive() external payable {
        revert("no");
    }
}

contract GasBurner {
    receive() external payable {
        while (true) {}
    }
}

/// @notice Discount source returning a fixed value / reverting / returning garbage.
contract MockDiscount {
    uint256 public value;
    uint8 public mode; // 0 normal, 1 revert, 2 short returndata, 3 burn gas

    function set(uint256 v, uint8 m) external {
        value = v;
        mode = m;
    }

    fallback(bytes calldata) external returns (bytes memory) {
        if (mode == 1) revert("x");
        if (mode == 2) return hex"01";
        if (mode == 3) while (true) {}
        return abi.encode(value);
    }
}
