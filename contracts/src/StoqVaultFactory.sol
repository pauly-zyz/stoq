// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {StoqVault} from "./StoqVault.sol";
import {IStoqFactory} from "./interfaces/IStoqFactory.sol";

/// @title StoqVaultFactory
/// @notice Deploys per-user StoqVault clones at CREATE2 addresses derived from the
///         user's public key set, and holds the protocol-fee parameters.
/// @dev    The owner (intended: Safe multisig) can ONLY change fee parameters, and
///         only through a 7-day timelock built into this contract. The fee is capped
///         at 0.5 % in code. The owner has no power over vault funds.
contract StoqVaultFactory is IStoqFactory, Ownable2Step {
    uint256 public constant MAX_FEE_BPS = 50; // 0.5 %
    uint256 public constant PARAM_DELAY = 7 days;
    uint256 internal constant DISCOUNT_GAS = 30_000;

    address public immutable implementation;

    uint256 public feeBps;
    address public feeRecipient;
    /// @notice Optional fee-discount source (the $STOQ staking contract), 0 = none.
    address public feeDiscount;

    struct Params {
        uint256 feeBps;
        address feeRecipient;
        address feeDiscount;
    }

    Params public proposed;
    uint256 public proposedEta; // 0 = no proposal

    mapping(address => bool) public isVault;
    uint256 public vaultCount;

    event VaultCreated(address indexed vault, bytes32 root, bytes32 pubSeed);
    event ParamsProposed(uint256 feeBps, address indexed feeRecipient, address indexed feeDiscount, uint256 eta);
    event ParamsCancelled();
    event ParamsApplied(uint256 feeBps, address indexed feeRecipient, address indexed feeDiscount);

    error FeeTooHigh();
    error NoProposal();
    error TooEarly();

    constructor(address owner_, uint256 feeBps_, address feeRecipient_) Ownable(owner_) {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        implementation = address(new StoqVault(address(this)));
        feeBps = feeBps_;
        feeRecipient = feeRecipient_;
        emit ParamsApplied(feeBps_, feeRecipient_, address(0));
    }

    // ------------------------------------------------------------------ vaults
    function salt(bytes32 root, bytes32 pubSeed) public pure returns (bytes32) {
        return keccak256(abi.encode(root, pubSeed));
    }

    /// @notice Address the vault for (root, pubSeed) has / will have.
    function predictVault(bytes32 root, bytes32 pubSeed) public view returns (address) {
        return Clones.predictDeterministicAddress(implementation, salt(root, pubSeed));
    }

    /// @notice Deploy the vault for an initial key set. Anyone may call (e.g. a relayer);
    ///         the result depends only on (root, pubSeed).
    function createVault(bytes32 root, bytes32 pubSeed) external returns (address vault) {
        vault = Clones.cloneDeterministic(implementation, salt(root, pubSeed));
        isVault[vault] = true;
        unchecked {
            ++vaultCount;
        }
        emit VaultCreated(vault, root, pubSeed);
        StoqVault(payable(vault)).initialize(root, pubSeed); // trusted: our own implementation
    }

    // ------------------------------------------------------------------ fees
    /// @inheritdoc IStoqFactory
    function feeBpsFor(address vault) external view returns (uint256 bps) {
        bps = feeBps;
        address d = feeDiscount;
        if (bps == 0 || d == address(0)) return bps;
        // Bounded, non-reverting read: a broken discount source just means "no discount".
        bool ok;
        uint256 discount;
        bytes memory data = abi.encodeWithSelector(bytes4(keccak256("feeDiscountBps(address)")), vault);
        assembly ("memory-safe") {
            ok := staticcall(DISCOUNT_GAS, d, add(data, 0x20), mload(data), 0x00, 0x20)
            if lt(returndatasize(), 0x20) { ok := 0 }
            discount := mload(0x00)
        }
        if (!ok) return bps;
        if (discount > 10_000) discount = 10_000;
        bps = (bps * (10_000 - discount)) / 10_000;
    }

    /// @notice Propose new fee parameters; applicable after 7 days.
    function proposeParams(uint256 feeBps_, address feeRecipient_, address feeDiscount_) external onlyOwner {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        proposed = Params(feeBps_, feeRecipient_, feeDiscount_);
        uint256 eta = block.timestamp + PARAM_DELAY;
        proposedEta = eta;
        emit ParamsProposed(feeBps_, feeRecipient_, feeDiscount_, eta);
    }

    function cancelParams() external onlyOwner {
        if (proposedEta == 0) revert NoProposal();
        delete proposed;
        proposedEta = 0;
        emit ParamsCancelled();
    }

    /// @notice Apply the proposal once its 7-day delay has passed. Callable by anyone.
    function applyParams() external {
        uint256 eta = proposedEta;
        if (eta == 0) revert NoProposal();
        if (block.timestamp < eta) revert TooEarly();
        Params memory p = proposed;
        feeBps = p.feeBps;
        feeRecipient = p.feeRecipient;
        feeDiscount = p.feeDiscount;
        delete proposed;
        proposedEta = 0;
        emit ParamsApplied(p.feeBps, p.feeRecipient, p.feeDiscount);
    }

    /// @dev Renouncing would freeze fee parameters forever; allowed but explicit.
    function renounceOwnership() public override onlyOwner {
        super.renounceOwnership();
    }
}
