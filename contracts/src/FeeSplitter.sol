// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

interface IStakingRewards {
    function notifyReward(address token, uint256 amount) external payable;
}

/// @title FeeSplitter
/// @notice Protocol fee recipient. `distribute(token)` sends `stakerShareBps` of the
///         balance to $STOQ stakers and the rest to the treasury. Immutable, no owner.
contract FeeSplitter is ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    IStakingRewards public immutable staking;
    address public immutable treasury;
    uint256 public immutable stakerShareBps;

    event Distributed(address indexed token, uint256 toStakers, uint256 toTreasury);

    error BadShare();

    constructor(IStakingRewards staking_, address treasury_, uint256 stakerShareBps_) {
        if (stakerShareBps_ > 10_000) revert BadShare();
        staking = staking_;
        treasury = treasury_;
        stakerShareBps = stakerShareBps_;
    }

    receive() external payable {}

    function distribute(address token) external nonReentrant {
        if (token == address(0)) {
            uint256 bal = address(this).balance;
            uint256 s = (bal * stakerShareBps) / 10_000;
            if (s != 0) staking.notifyReward{value: s}(address(0), s);
            (bool ok,) = treasury.call{value: bal - s}("");
            require(ok, "treasury");
            emit Distributed(token, s, bal - s);
        } else {
            IERC20 t = IERC20(token);
            uint256 bal = t.balanceOf(address(this));
            uint256 s = (bal * stakerShareBps) / 10_000;
            if (s != 0) {
                t.forceApprove(address(staking), s);
                staking.notifyReward(token, s);
            }
            t.safeTransfer(treasury, bal - s);
            emit Distributed(token, s, bal - s);
        }
    }
}
