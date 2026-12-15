// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VaultBase} from "./utils/VaultBase.sol";
import {StoqVault} from "../src/StoqVault.sol";
import {MockERC20} from "./utils/Mocks.sol";

/// @notice Token that re-enters the vault during transfer with a pre-signed call.
contract ReenteringToken is MockERC20 {
    address public target;
    bytes public data;
    bool public armed;
    bool public reentrySucceeded;

    constructor() MockERC20("Evil", "EVIL", 18) {}

    function arm(address t, bytes calldata d) external {
        target = t;
        data = d;
        armed = true;
    }

    function transfer(address to, uint256 v) public override returns (bool) {
        if (armed) {
            armed = false;
            (bool ok,) = target.call(data);
            reentrySucceeded = ok;
        }
        return super.transfer(to, v);
    }
}

/// @notice ETH recipient that re-enters on receive.
contract ReenteringReceiver {
    address public target;
    bytes public data;
    bool public reentrySucceeded;
    uint256 public received;

    function arm(address t, bytes calldata d) external {
        target = t;
        data = d;
    }

    receive() external payable {
        received += msg.value;
        if (target != address(0)) {
            address t = target;
            target = address(0);
            (bool ok,) = t.call(data);
            reentrySucceeded = ok;
        }
    }
}

contract ReentrancyTest is VaultBase {
    function test_tokenReentryIntoWithdrawBlocked() public {
        ReenteringToken t = new ReenteringToken();
        t.mint(address(vault), 100);
        uint256 dl = block.timestamp + 60;
        // outer: leaf 0, nonce 0. inner (pre-signed for nonce 1, leaf 1): drain ETH
        bytes memory outer = ks.sign(0, _msg(vault, vault.WITHDRAW(), _wp(address(t), alice, 10, address(0), 0, dl)));
        bytes32 innerMsg = keccak256(
            abi.encode(vault.WITHDRAW(), block.chainid, address(vault), uint256(1), _wp(address(0), address(t), 50 ether, address(0), 0, dl))
        );
        bytes memory inner = ks.sign(1, innerMsg);
        t.arm(address(vault), abi.encodeCall(StoqVault.withdraw, (address(0), address(t), 50 ether, address(0), 0, dl, inner)));
        vault.withdraw(address(t), alice, 10, address(0), 0, dl, outer);
        assertFalse(t.reentrySucceeded());
        assertEq(address(t).balance, 0);
        assertEq(address(vault).balance, 100 ether);
        assertEq(vault.nonce(), 1);
    }

    function test_ethRecipientReentryIntoExecuteBlocked() public {
        // queue an op with delay 0, then a withdraw whose recipient tries to execute it re-entrantly
        bytes memory sig = ks.sign(0, _msg(vault, vault.SET_DELAY(), keccak256(abi.encode(uint256(0)))));
        vault.setDelay(0, sig);
        ReenteringReceiver r = new ReenteringReceiver();
        uint256 dl = block.timestamp + 60;
        bytes32 wp = _wp(address(0), address(r), 1 ether, address(0), 0, dl);
        sig = ks.sign(1, _msg(vault, vault.QUEUE(), keccak256(abi.encode(vault.WITHDRAW(), wp))));
        uint256 id = vault.queueWithdraw(address(0), address(r), 1 ether, address(0), 0, dl, sig);
        r.arm(address(vault), abi.encodeCall(StoqVault.executeWithdraw, (id, address(0), address(r), 1 ether, address(0), 0, dl)));
        vault.executeWithdraw(id, address(0), address(r), 1 ether, address(0), 0, dl);
        assertFalse(r.reentrySucceeded());
        assertEq(r.received(), 1 ether); // exactly once
    }

    function test_ethRecipientReentryIntoWithdrawBlocked() public {
        ReenteringReceiver r = new ReenteringReceiver();
        uint256 dl = block.timestamp + 60;
        bytes memory outer = ks.sign(0, _msg(vault, vault.WITHDRAW(), _wp(address(0), address(r), 1 ether, address(0), 0, dl)));
        bytes32 innerMsg = keccak256(
            abi.encode(vault.WITHDRAW(), block.chainid, address(vault), uint256(1), _wp(address(0), address(r), 1 ether, address(0), 0, dl))
        );
        r.arm(address(vault), abi.encodeCall(StoqVault.withdraw, (address(0), address(r), 1 ether, address(0), 0, dl, ks.sign(1, innerMsg))));
        vault.withdraw(address(0), address(r), 1 ether, address(0), 0, dl, outer);
        assertFalse(r.reentrySucceeded());
        assertEq(r.received(), 1 ether);
    }
}
