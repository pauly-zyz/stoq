// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VaultBase} from "./utils/VaultBase.sol";
import {MockStock} from "./utils/MockStock.sol";
import {StoqVault} from "../src/StoqVault.sol";
import {StoqVaultFactory} from "../src/StoqVaultFactory.sol";
import {TestKeySet} from "./utils/WotsRef.sol";

/// Stage 8: tokenized stocks. Robinhood stock tokens have no allowlist (a vault can hold them), but
/// the issuer can pause transfers, block addresses and burn from any address. These tests pin down
/// what that means for a Stoq vault: nothing the issuer does lets anyone else take funds, a paused or
/// blocked token never consumes the user's key on-chain, and other assets in the vault stay usable.
contract StockTokensTest is VaultBase {
    MockStock tsla;

    function setUp() public override {
        super.setUp();
        tsla = new MockStock("Tesla Robinhood Token", "TSLA");
        tsla.mint(alice, 10e18);
        vm.prank(alice);
        tsla.transfer(address(vault), 10e18); // deposit is a plain transfer from anyone
    }

    function test_depositAndWithdraw() public {
        _withdraw(address(tsla), alice, 4e18);
        assertEq(tsla.balanceOf(alice), 4e18);
        assertEq(tsla.balanceOf(address(vault)), 6e18);
    }

    function test_pausedToken_withdrawRevertsAndKeyStaysUnused() public {
        tsla.setPaused(true);
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(tsla), alice, 1e18, address(0), 0, dl));
        uint256 n = vault.nonce();
        vm.expectRevert(MockStock.IsPaused.selector);
        vault.withdraw(address(tsla), alice, 1e18, address(0), 0, dl, sig);
        assertEq(vault.nonce(), n, "nonce unchanged");
        assertFalse(vault.isLeafUsed(nextLeaf - 1), "leaf not marked used on-chain");
        // ETH and other tokens in the same vault are unaffected
        _withdraw(address(0), alice, 1 ether);
        assertEq(alice.balance, 1 ether);
        // after unpause, a fresh key withdraws the stock
        tsla.setPaused(false);
        _withdraw(address(tsla), alice, 1e18);
        assertEq(tsla.balanceOf(alice), 1e18);
    }

    function test_registryPause_alsoBlocks() public {
        tsla.setRegistryPaused(true);
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(tsla), alice, 1e18, address(0), 0, dl));
        vm.expectRevert(MockStock.IsPaused.selector);
        vault.withdraw(address(tsla), alice, 1e18, address(0), 0, dl, sig);
    }

    function test_blockedVault_freezesOnlyThatToken() public {
        tsla.setBlocked(address(vault), true);
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(tsla), alice, 1e18, address(0), 0, dl));
        vm.expectRevert(abi.encodeWithSelector(MockStock.Blocked.selector, address(vault)));
        vault.withdraw(address(tsla), alice, 1e18, address(0), 0, dl, sig);
        _withdraw(address(usdg), alice, 5e6);
        assertEq(usdg.balanceOf(alice), 5e6);
    }

    function test_blockedRecipient_userPicksAnother() public {
        tsla.setBlocked(alice, true);
        address bob = makeAddr("bob");
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(tsla), alice, 1e18, address(0), 0, dl));
        vm.expectRevert(abi.encodeWithSelector(MockStock.Blocked.selector, alice));
        vault.withdraw(address(tsla), alice, 1e18, address(0), 0, dl, sig);
        _withdraw(address(tsla), bob, 1e18);
        assertEq(tsla.balanceOf(bob), 1e18);
    }

    function test_blockedFeeRecipient_feeSkippedWithdrawalSucceeds() public {
        vm.prank(owner);
        factory.proposeParams(50, treasury, address(0));
        vm.warp(block.timestamp + factory.PARAM_DELAY());
        factory.applyParams();
        tsla.setBlocked(treasury, true);
        _withdraw(address(tsla), alice, 2e18);
        assertEq(tsla.balanceOf(alice), 2e18, "full amount, fee skipped");
        assertEq(tsla.balanceOf(treasury), 0);
    }

    function test_relayerFeeInStock() public {
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(tsla), alice, 3e18, relayer, 1e17, dl));
        vm.prank(relayer);
        vault.withdraw(address(tsla), alice, 3e18, relayer, 1e17, dl, sig);
        assertEq(tsla.balanceOf(alice), 3e18);
        assertEq(tsla.balanceOf(relayer), 1e17);
    }

    /// The issuer can burn tokens held by a vault. This is outside Stoq's control and is documented to users;
    /// the test exists so the behaviour is explicit, not hidden.
    function test_issuerAdminBurn_isAnIssuerPower() public {
        tsla.adminBurn(address(vault), 2e18);
        assertEq(tsla.balanceOf(address(vault)), 8e18);
    }

    function test_uiMultiplier_doesNotChangeVaultAccounting() public {
        tsla.setMultiplier(2e18); // e.g. a 2:1 split shown to users
        assertEq(tsla.balanceOfUI(address(vault)), 20e18);
        _withdraw(address(tsla), alice, 10e18); // raw units are what the vault moves
        assertEq(tsla.balanceOf(address(vault)), 0);
    }

    function testFuzz_nobodyButTheKeyMovesStock(address attacker, uint256 amount) public {
        vm.assume(attacker != address(0) && attacker != address(vault));
        amount = bound(amount, 1, 10e18);
        uint256 dl = block.timestamp + 1 hours;
        // a signature for a different recipient cannot be redirected
        bytes memory sig = _signNext(vault.WITHDRAW(), _wp(address(tsla), alice, amount, address(0), 0, dl));
        vm.prank(attacker);
        vm.expectRevert();
        vault.withdraw(address(tsla), attacker, amount, address(0), 0, dl, sig);
        assertEq(tsla.balanceOf(address(vault)), 10e18);
    }
}

/// Real Robinhood stock tokens on a mainnet fork. Runs only with MAINNET_FORK=1.
contract StockTokensForkTest is VaultBase {
    address constant FACTORY = 0x6F6A20Ce6262004705E4248531cBf9Cefa885600;
    address constant TSLA = 0x322F0929c4625eD5bAd873c95208D54E1c003b2d;
    address constant AAPL = 0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9;
    address constant TSLA_HOLDER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;
    address constant AAPL_HOLDER = 0xA769eE1edDfdD9F60C776e8F058F4B684D2DC0B4;

    bool on;

    function setUp() public override {
        on = vm.envOr("MAINNET_FORK", false);
        if (!on) return;
        vm.createSelectFork("https://rpc.mainnet.chain.robinhood.com");
        factory = StoqVaultFactory(FACTORY);
        ks = new TestKeySet(keccak256("fork-sk"), keccak256("fork-ps"), 8);
        vault = StoqVault(payable(factory.createVault(ks.root(), ks.pubSeed())));
    }

    function _roundTrip(address token, address holder) internal {
        uint256 amt = IERC20(token).balanceOf(holder) / 10;
        require(amt > 0, "holder empty");
        vm.prank(holder);
        IERC20(token).transfer(address(vault), amt);
        assertEq(IERC20(token).balanceOf(address(vault)), amt, "deposited");
        _withdraw(token, alice, amt);
        assertEq(IERC20(token).balanceOf(alice), amt, "withdrawn with WOTS+");
        assertEq(IERC20(token).balanceOf(address(vault)), 0);
    }

    function test_fork_tslaRoundTrip() public {
        if (!on) return;
        _roundTrip(TSLA, TSLA_HOLDER);
    }

    function test_fork_aaplRoundTrip() public {
        if (!on) return;
        _roundTrip(AAPL, AAPL_HOLDER);
    }
}
