// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {WotsVerifier} from "./libraries/WotsVerifier.sol";
import {IStoqFactory} from "./interfaces/IStoqFactory.sol";

/// @title EmergencyMigrationRegistry
/// @notice Escape hatch for tokens that are NOT yet in a Stoq vault.
///         1. Today (ECDSA still safe) a user commits H(root, pubSeed) of a PQ key set
///            and approves tokens to this registry.
///         2. If the multisig declares an emergency (e.g. ECDSA broken), after a
///            timelock only the holder of the committed PQ key can move the approved
///            tokens — and only into a Stoq vault.
///         Commits are closed as soon as an emergency is scheduled, so an attacker who
///         already broke ECDSA cannot register afterwards.
/// @dev    Trust: the owner (multisig) can only schedule/cancel/activate the emergency.
///         It can never move tokens. See README "Emergency registry trust model".
contract EmergencyMigrationRegistry is Ownable2Step, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    bytes32 public constant MIGRATE = keccak256("STOQ/v1/MIGRATE");
    uint256 public constant EMERGENCY_DELAY = 2 days;

    IStoqFactory public immutable factory;

    mapping(address => bytes32) public commitments;
    mapping(address => uint256) public nonces;
    mapping(address => mapping(uint256 => uint256)) private _usedLeaves;

    uint256 public emergencyEta; // 0 = not scheduled
    bool public emergencyActive;

    event Committed(address indexed account, bytes32 commitment);
    event EmergencyScheduled(uint256 eta);
    event EmergencyCancelled();
    event EmergencyActivated();
    event Migrated(address indexed account, address indexed token, uint256 amount, address indexed vault, uint256 leafIndex, uint256 nonce);

    error CommitsClosed();
    error NotActive();
    error AlreadyScheduled();
    error NotScheduled();
    error TooEarly();
    error BadCommitment();
    error NotAVault();
    error InvalidSignature();
    error LeafAlreadyUsed(uint256 leafIndex);
    error Expired();

    constructor(address owner_, IStoqFactory factory_) Ownable(owner_) {
        factory = factory_;
    }

    function commitsOpen() public view returns (bool) {
        return emergencyEta == 0 && !emergencyActive;
    }

    /// @notice Register (or replace) the caller's PQ key commitment = keccak256(abi.encode(root, pubSeed)).
    function commit(bytes32 commitment) external {
        if (!commitsOpen()) revert CommitsClosed();
        if (commitment == bytes32(0)) revert BadCommitment();
        commitments[msg.sender] = commitment;
        emit Committed(msg.sender, commitment);
    }

    // ---------------------------------------------------------------- emergency switch
    function scheduleEmergency() external onlyOwner {
        if (emergencyEta != 0 || emergencyActive) revert AlreadyScheduled();
        uint256 eta = block.timestamp + EMERGENCY_DELAY;
        emergencyEta = eta;
        emit EmergencyScheduled(eta);
    }

    function cancelEmergency() external onlyOwner {
        if (emergencyEta == 0 || emergencyActive) revert NotScheduled();
        emergencyEta = 0;
        emit EmergencyCancelled();
    }

    /// @notice Anyone can activate once the timelock has passed. Activation is permanent.
    function activateEmergency() external {
        uint256 eta = emergencyEta;
        if (eta == 0 || emergencyActive) revert NotScheduled();
        if (block.timestamp < eta) revert TooEarly();
        emergencyActive = true;
        emit EmergencyActivated();
    }

    // ---------------------------------------------------------------- migration
    function isLeafUsed(address account, uint256 leafIndex) external view returns (bool) {
        if (leafIndex >= 1024) return true;
        return (_usedLeaves[account][leafIndex >> 8] >> (leafIndex & 255)) & 1 == 1;
    }

    function migratePayload(address account, address token, uint256 amount, address vault, uint256 deadline)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(account, token, amount, vault, deadline));
    }

    function messageFor(address account, bytes32 payload) public view returns (bytes32) {
        return keccak256(abi.encode(MIGRATE, block.chainid, address(this), nonces[account], payload));
    }

    /// @notice Move `amount` of `token` (approved by `account`) into a Stoq vault.
    ///         Requires the emergency to be active and a WOTS+ signature from the key
    ///         set committed by `account`. Callable by anyone (e.g. a relayer).
    function migrate(
        address account,
        address token,
        uint256 amount,
        address vault,
        uint256 deadline,
        bytes32 root,
        bytes32 pubSeed,
        bytes calldata sig
    ) external nonReentrant {
        if (!emergencyActive) revert NotActive();
        if (block.timestamp > deadline) revert Expired();
        if (commitments[account] == bytes32(0) || commitments[account] != keccak256(abi.encode(root, pubSeed))) revert BadCommitment();
        if (!factory.isVault(vault)) revert NotAVault();

        (uint256 leaf, uint256 n) = _authorize(account, migratePayload(account, token, amount, vault, deadline), root, pubSeed, sig);

        IERC20(token).safeTransferFrom(account, vault, amount);
        emit Migrated(account, token, amount, vault, leaf, n);
    }

    function _authorize(address account, bytes32 payload, bytes32 root, bytes32 pubSeed, bytes calldata sig)
        internal
        returns (uint256 leaf, uint256 n)
    {
        n = nonces[account];
        bytes32 message = keccak256(abi.encode(MIGRATE, block.chainid, address(this), n, payload));
        bool ok;
        (ok, leaf) = WotsVerifier.verify(root, pubSeed, message, sig);
        if (!ok) revert InvalidSignature();
        uint256 bit = 1 << (leaf & 255);
        uint256 word = _usedLeaves[account][leaf >> 8];
        if (word & bit != 0) revert LeafAlreadyUsed(leaf);
        _usedLeaves[account][leaf >> 8] = word | bit;
        nonces[account] = n + 1;
    }
}
