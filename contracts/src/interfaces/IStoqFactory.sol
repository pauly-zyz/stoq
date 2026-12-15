// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IStoqFactory {
    /// @notice Protocol fee (in basis points) that applies to withdrawals of `vault`.
    ///         Never exceeds MAX_FEE_BPS and never reverts.
    function feeBpsFor(address vault) external view returns (uint256);
    function feeRecipient() external view returns (address);
    function isVault(address vault) external view returns (bool);
}

interface IFeeDiscount {
    /// @notice Discount in basis points OF the fee (0..10000) for `vault`.
    function feeDiscountBps(address vault) external view returns (uint256);
}
