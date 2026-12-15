// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {StoqVault} from "../../src/StoqVault.sol";
import {StoqVaultFactory} from "../../src/StoqVaultFactory.sol";
import {TestKeySet} from "../utils/WotsRef.sol";
import {MockERC20} from "../utils/Mocks.sol";

contract Handler is Test {
    StoqVault public vault;
    TestKeySet public ks;
    MockERC20 public token;

    uint256 public nextLeaf;
    uint256 public ghostDeposited; // token
    uint256 public ghostAuthorizedOut; // token
    uint256 public ghostEthDeposited;
    uint256 public ghostEthAuthorizedOut;
    uint256 public ghostSuccess;
    uint256 public ghostDoubleUse; // must stay 0
    mapping(uint256 => bool) public leafSeen;
    uint256[] public usedLeaves;
    bytes[] internal _pastSigs;
    address[] internal _pastTo;
    uint256[] internal _pastAmt;

    address constant RCPT = address(0xBEEF);

    constructor(StoqVault v, TestKeySet k, MockERC20 t) {
        vault = v;
        ks = k;
        token = t;
    }

    function deposit(uint256 amt, bool eth) external {
        amt = bound(amt, 1, 1e24);
        if (eth) {
            vm.deal(address(this), amt);
            (bool ok,) = address(vault).call{value: amt}("");
            require(ok);
            ghostEthDeposited += amt;
        } else {
            token.mint(address(vault), amt);
            ghostDeposited += amt;
        }
    }

    function validWithdraw(uint256 amt, bool eth) external {
        if (nextLeaf >= ks.real()) return;
        uint256 bal = eth ? address(vault).balance : token.balanceOf(address(vault));
        if (bal == 0) return;
        amt = bound(amt, 1, bal);
        address tk = eth ? address(0) : address(token);
        uint256 dl = block.timestamp + 1;
        bytes32 m = keccak256(
            abi.encode(vault.WITHDRAW(), block.chainid, address(vault), vault.nonce(), keccak256(abi.encode(tk, RCPT, amt, address(0), uint256(0), dl)))
        );
        uint256 leaf = nextLeaf++;
        bytes memory sig = ks.sign(leaf, m);
        vault.withdraw(tk, RCPT, amt, address(0), 0, dl, sig);
        if (leafSeen[leaf]) ghostDoubleUse++;
        leafSeen[leaf] = true;
        usedLeaves.push(leaf);
        _pastSigs.push(sig);
        _pastTo.push(RCPT);
        _pastAmt.push(amt);
        ghostSuccess++;
        if (eth) ghostEthAuthorizedOut += amt;
        else ghostAuthorizedOut += amt;
    }

    /// Replay an old signature (any params): must always fail.
    function replayOld(uint256 idx, uint256 amt) external {
        if (_pastSigs.length == 0) return;
        idx = bound(idx, 0, _pastSigs.length - 1);
        try vault.withdraw(address(token), _pastTo[idx], bound(amt, 1, 1e24), address(0), 0, block.timestamp + 1, _pastSigs[idx]) {
            ghostDoubleUse++;
        } catch {}
    }

    /// Re-sign the current nonce with an already-used leaf: must always fail.
    function reuseLeaf(uint256 idx) external {
        if (usedLeaves.length == 0) return;
        uint256 leaf = usedLeaves[bound(idx, 0, usedLeaves.length - 1)];
        uint256 dl = block.timestamp + 1;
        bytes32 m = keccak256(
            abi.encode(vault.WITHDRAW(), block.chainid, address(vault), vault.nonce(), keccak256(abi.encode(address(token), RCPT, uint256(1), address(0), uint256(0), dl)))
        );
        try vault.withdraw(address(token), RCPT, 1, address(0), 0, dl, ks.sign(leaf, m)) {
            ghostDoubleUse++;
        } catch {}
    }

    /// Random garbage signature from a random sender: must always fail.
    function garbage(bytes32 seed, address sender, uint256 amt) external {
        bytes memory sig = new bytes(2468);
        for (uint256 i; i < 2468; i += 32) {
            bytes32 r = keccak256(abi.encode(seed, i));
            assembly { mstore(add(add(sig, 0x20), i), r) }
        }
        sig[0] = 0;
        sig[1] = 0;
        vm.prank(sender);
        try vault.withdraw(address(token), sender, bound(amt, 1, 1e24), address(0), 0, block.timestamp + 1, sig) {
            ghostDoubleUse++;
        } catch {}
    }

    function warp(uint256 s) external {
        vm.warp(block.timestamp + bound(s, 0, 30 days));
    }

    function usedLeavesLength() external view returns (uint256) {
        return usedLeaves.length;
    }
}

contract VaultInvariantTest is Test {
    Handler h;
    StoqVault vault;
    MockERC20 token;

    function setUp() public {
        vm.warp(1_800_000_000);
        StoqVaultFactory f = new StoqVaultFactory(address(this), 0, address(0));
        TestKeySet ks = new TestKeySet(keccak256("inv-sk"), keccak256("inv-ps"), 64);
        vault = StoqVault(payable(f.createVault(ks.root(), ks.pubSeed())));
        token = new MockERC20("T", "T", 18);
        h = new Handler(vault, ks, token);
        targetContract(address(h));
    }

    /// Funds leave ONLY through valid signatures: balance == deposits - signed withdrawals.
    function invariant_fundsOnlyLeaveWithValidSignature() public view {
        assertEq(token.balanceOf(address(vault)), h.ghostDeposited() - h.ghostAuthorizedOut());
        assertEq(address(vault).balance, h.ghostEthDeposited() - h.ghostEthAuthorizedOut());
        assertEq(token.balanceOf(address(0xBEEF)), h.ghostAuthorizedOut());
    }

    /// A used leaf can never be used again; no replay ever succeeds.
    function invariant_noLeafReuseOrReplay() public view {
        assertEq(h.ghostDoubleUse(), 0);
        assertEq(vault.usedLeafCount(), h.ghostSuccess());
        assertEq(vault.nonce(), h.ghostSuccess());
        for (uint256 i; i < h.usedLeavesLength(); ++i) assertTrue(vault.isLeafUsed(h.usedLeaves(i)));
    }
}
