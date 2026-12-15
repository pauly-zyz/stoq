// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IFeeDiscount} from "./interfaces/IStoqFactory.sol";

/// @title StoqStaking
/// @notice Stake $STOQ to (1) give a Stoq vault a tiered withdrawal-fee discount and
///         (2) earn a share of protocol fees (reward-per-token accounting, several
///         reward tokens; address(0) = ETH). Unstaking has a 7-day cooldown.
/// @dev    No owner, no admin. Tiers and cooldown are constants.
contract StoqStaking is IFeeDiscount, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    uint256 public constant COOLDOWN = 7 days;
    uint256 internal constant PRECISION = 1e36;

    IERC20 public immutable stoq;

    struct Staker {
        uint256 amount; // active stake (counts for discount + rewards)
        address vault; // beneficiary vault of the discount
        uint256 cooling; // amount in cooldown
        uint256 cooldownEnd;
    }

    mapping(address => Staker) public stakers;
    mapping(address => uint256) public vaultStake;
    uint256 public totalStaked;

    // reward-per-token per reward token
    mapping(address => uint256) public rewardPerToken;
    mapping(address => uint256) public undistributed; // rewards received while totalStaked == 0
    mapping(address => mapping(address => uint256)) public paidPerToken; // staker => token => rpt
    mapping(address => mapping(address => uint256)) public accrued; // staker => token => amount
    address[] public rewardTokens;
    mapping(address => bool) public isRewardToken;

    event Staked(address indexed staker, uint256 amount, address indexed vault);
    event VaultChanged(address indexed staker, address indexed vault);
    event UnstakeRequested(address indexed staker, uint256 amount, uint256 cooldownEnd);
    event Unstaked(address indexed staker, uint256 amount);
    event RewardNotified(address indexed token, uint256 amount);
    event RewardClaimed(address indexed staker, address indexed token, uint256 amount);

    error ZeroAmount();
    error CoolingDown();
    error Insufficient();
    error TooManyRewardTokens();
    error EthMismatch();

    constructor(IERC20 stoq_) {
        stoq = stoq_;
    }

    // ---------------------------------------------------------------- fee discount
    /// @notice Discount tiers by total stake assigned to the vault:
    ///         ≥ 1 000 STOQ → 10 %, ≥ 10 000 → 25 %, ≥ 100 000 → 50 %.
    function feeDiscountBps(address vault) external view returns (uint256) {
        uint256 s = vaultStake[vault];
        if (s >= 100_000e18) return 5000;
        if (s >= 10_000e18) return 2500;
        if (s >= 1_000e18) return 1000;
        return 0;
    }

    // ---------------------------------------------------------------- staking
    function stake(uint256 amount, address vault) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        _updateAll(msg.sender);
        Staker storage s = stakers[msg.sender];
        if (s.vault != vault) _moveVault(s, vault);
        s.amount += amount;
        vaultStake[vault] += amount;
        totalStaked += amount;
        stoq.safeTransferFrom(msg.sender, address(this), amount);
        emit Staked(msg.sender, amount, vault);
    }

    function setVault(address vault) external nonReentrant {
        Staker storage s = stakers[msg.sender];
        _moveVault(s, vault);
        emit VaultChanged(msg.sender, vault);
    }

    /// @notice Start the cooldown for `amount`. It stops counting immediately.
    function requestUnstake(uint256 amount) external nonReentrant {
        Staker storage s = stakers[msg.sender];
        if (amount == 0) revert ZeroAmount();
        if (amount > s.amount) revert Insufficient();
        _updateAll(msg.sender);
        s.amount -= amount;
        vaultStake[s.vault] -= amount;
        totalStaked -= amount;
        s.cooling += amount;
        s.cooldownEnd = block.timestamp + COOLDOWN;
        emit UnstakeRequested(msg.sender, amount, s.cooldownEnd);
    }

    function withdraw() external nonReentrant {
        Staker storage s = stakers[msg.sender];
        uint256 amt = s.cooling;
        if (amt == 0) revert ZeroAmount();
        if (block.timestamp < s.cooldownEnd) revert CoolingDown();
        s.cooling = 0;
        stoq.safeTransfer(msg.sender, amt);
        emit Unstaked(msg.sender, amt);
    }

    // ---------------------------------------------------------------- rewards
    /// @notice Add rewards for current stakers. Anyone may call (the FeeSplitter does).
    ///         ETH: token == address(0) and msg.value == amount.
    function notifyReward(address token, uint256 amount) external payable nonReentrant {
        if (token == address(0)) {
            if (msg.value != amount) revert EthMismatch();
        } else {
            if (msg.value != 0) revert EthMismatch();
            uint256 before = IERC20(token).balanceOf(address(this));
            IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
            amount = IERC20(token).balanceOf(address(this)) - before; // fee-on-transfer safe
        }
        if (amount == 0) return;
        if (!isRewardToken[token]) {
            if (rewardTokens.length >= 16) revert TooManyRewardTokens();
            isRewardToken[token] = true;
            rewardTokens.push(token);
        }
        uint256 total = totalStaked;
        uint256 pool = amount + undistributed[token];
        if (total == 0) {
            undistributed[token] = pool;
        } else {
            undistributed[token] = 0;
            rewardPerToken[token] += (pool * PRECISION) / total;
        }
        emit RewardNotified(token, amount);
    }

    function earned(address staker, address token) public view returns (uint256) {
        return accrued[staker][token]
            + (stakers[staker].amount * (rewardPerToken[token] - paidPerToken[staker][token])) / PRECISION;
    }

    function claim(address token) public nonReentrant {
        _update(msg.sender, token);
        uint256 amt = accrued[msg.sender][token];
        if (amt == 0) return;
        accrued[msg.sender][token] = 0;
        if (token == address(0)) {
            (bool ok,) = msg.sender.call{value: amt}("");
            require(ok, "eth");
        } else {
            IERC20(token).safeTransfer(msg.sender, amt);
        }
        emit RewardClaimed(msg.sender, token, amt);
    }

    function rewardTokenCount() external view returns (uint256) {
        return rewardTokens.length;
    }

    // ---------------------------------------------------------------- internals
    function _moveVault(Staker storage s, address vault) internal {
        vaultStake[s.vault] -= s.amount;
        vaultStake[vault] += s.amount;
        s.vault = vault;
    }

    function _update(address staker, address token) internal {
        uint256 rpt = rewardPerToken[token];
        accrued[staker][token] += (stakers[staker].amount * (rpt - paidPerToken[staker][token])) / PRECISION;
        paidPerToken[staker][token] = rpt;
    }

    function _updateAll(address staker) internal {
        uint256 n = rewardTokens.length;
        for (uint256 i; i < n; ++i) _update(staker, rewardTokens[i]);
    }
}
