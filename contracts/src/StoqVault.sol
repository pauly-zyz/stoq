// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {WotsVerifier} from "./libraries/WotsVerifier.sol";
import {IStoqFactory} from "./interfaces/IStoqFactory.sol";

/// @title StoqVault
/// @notice Per-user vault (EIP-1167 clone). Anyone may deposit. Every outflow and
///         every security-relevant change requires a WOTS+ signature (SPEC.md).
///         There is NO owner, NO admin and NO upgrade path: nobody, including the
///         Stoq team, can move funds without the user's post-quantum signature.
///         msg.sender is irrelevant for authorization.
contract StoqVault is ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------ constants
    bytes32 public constant WITHDRAW = keccak256("STOQ/v1/WITHDRAW");
    bytes32 public constant ROTATE = keccak256("STOQ/v1/ROTATE");
    bytes32 public constant QUEUE = keccak256("STOQ/v1/QUEUE");
    bytes32 public constant CANCEL = keccak256("STOQ/v1/CANCEL");
    bytes32 public constant SET_DELAY = keccak256("STOQ/v1/SET_DELAY");
    bytes32 public constant SET_THRESHOLD = keccak256("STOQ/v1/SET_THRESHOLD");

    uint256 public constant MAX_FEE_BPS = 50; // 0.5 %, hard cap (also enforced in factory)
    uint256 public constant MAX_DELAY = 30 days;
    uint256 internal constant FEE_PUSH_GAS = 50_000;

    /// @notice Factory that created this vault (immutable in the shared implementation code).
    IStoqFactory public immutable factory;

    // ------------------------------------------------------------------ storage
    bytes32 public root;
    bytes32 public pubSeed;
    /// @notice Incremented on every signed action (replay protection).
    uint256 public nonce;
    /// @notice Number of rotations performed; equals the setIndex of the active key set
    ///         when the user follows SPEC §10.
    uint256 public keySetIndex;
    /// @dev used-leaf bitmap, key = keySetIndex * 4 + word
    mapping(uint256 => uint256) private _usedLeaves;

    /// @notice Optional withdrawal timelock (0 = disabled).
    uint256 public delay;
    /// @notice Per-token amount below which a withdrawal is instant while the timelock is on.
    ///         0 (default) = every withdrawal of that token is delayed.
    mapping(address => uint256) public threshold;

    struct Pending {
        bytes32 opHash; // keccak256(abi.encode(innerTag, innerPayload)); 0 = none
        uint64 executeAfter;
    }

    mapping(uint256 => Pending) public pending;
    uint256 public pendingCount;

    // ------------------------------------------------------------------ events
    event Initialized(bytes32 root, bytes32 pubSeed);
    event Received(address indexed from, uint256 amount);
    event Withdrawn(
        address indexed token,
        address indexed to,
        uint256 amount,
        uint256 protocolFee,
        address relayer,
        uint256 relayerFee,
        uint256 leafIndex,
        uint256 nonce
    );
    event Rotated(bytes32 newRoot, bytes32 newPubSeed, uint256 keySetIndex, uint256 leafIndex, uint256 nonce);
    event Queued(uint256 indexed id, bytes32 indexed innerTag, bytes32 innerPayload, uint256 executeAfter, uint256 leafIndex, uint256 nonce);
    event Cancelled(uint256 indexed id, uint256 leafIndex, uint256 nonce);
    event Executed(uint256 indexed id);
    event DelayChanged(uint256 delay);
    event ThresholdChanged(address indexed token, uint256 threshold);
    event FeeSkipped(address indexed token, uint256 fee);

    // ------------------------------------------------------------------ errors
    error AlreadyInitialized();
    error NotFactory();
    error InvalidKey();
    error InvalidSignature();
    error LeafAlreadyUsed(uint256 leafIndex);
    error Expired();
    error InvalidRelayer();
    error ZeroAddress();
    error TimelockRequired();
    error NotQueued();
    error TooEarly();
    error OpMismatch();
    error DelayTooLong();
    error EthTransferFailed();
    error InsufficientBalance();

    constructor(address factory_) {
        factory = IStoqFactory(factory_);
        // Lock the implementation itself.
        root = bytes32(uint256(1));
    }

    function initialize(bytes32 root_, bytes32 pubSeed_) external {
        if (msg.sender != address(factory)) revert NotFactory();
        if (root != bytes32(0)) revert AlreadyInitialized();
        if (root_ == bytes32(0) || pubSeed_ == bytes32(0)) revert InvalidKey();
        root = root_;
        pubSeed = pubSeed_;
        emit Initialized(root_, pubSeed_);
    }

    // ------------------------------------------------------------------ deposits
    receive() external payable {
        emit Received(msg.sender, msg.value);
    }

    // ------------------------------------------------------------------ views
    function isLeafUsed(uint256 leafIndex) public view returns (bool) {
        if (leafIndex >= 1024) return true;
        return (_usedLeaves[keySetIndex * 4 + (leafIndex >> 8)] >> (leafIndex & 255)) & 1 == 1;
    }

    /// @notice Used-leaf bitmap of the active key set: bit i of word (i >> 8).
    function usedLeafWords() external view returns (uint256[4] memory w) {
        uint256 base = keySetIndex * 4;
        for (uint256 i; i < 4; ++i) w[i] = _usedLeaves[base + i];
    }

    function usedLeafCount() external view returns (uint256 c) {
        uint256 base = keySetIndex * 4;
        for (uint256 i; i < 4; ++i) {
            uint256 x = _usedLeaves[base + i];
            while (x != 0) {
                x &= x - 1;
                ++c;
            }
        }
    }

    /// @notice The 32-byte message a WOTS+ key must sign for action `tag` (SPEC §8.2).
    function messageFor(bytes32 tag, bytes32 payload) public view returns (bytes32) {
        return keccak256(abi.encode(tag, block.chainid, address(this), nonce, payload));
    }

    function withdrawPayload(address token, address to, uint256 amount, address relayer, uint256 relayerFee, uint256 deadline)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(token, to, amount, relayer, relayerFee, deadline));
    }

    function rotatePayload(bytes32 newRoot, bytes32 newPubSeed) public pure returns (bytes32) {
        return keccak256(abi.encode(newRoot, newPubSeed));
    }

    /// @notice Whether a withdrawal of `amount` + `relayerFee` must go through the queue.
    function requiresQueue(address token, uint256 amount, uint256 relayerFee) public view returns (bool) {
        return delay != 0 && amount + relayerFee >= threshold[token];
    }

    // ------------------------------------------------------------------ signed actions
    /// @notice Withdraw ETH (`token == address(0)`) or an ERC-20. The vault debits
    ///         `amount + relayerFee`; `to` receives `amount - protocolFee`.
    function withdraw(
        address token,
        address to,
        uint256 amount,
        address relayer,
        uint256 relayerFee,
        uint256 deadline,
        bytes calldata sig
    ) external nonReentrant {
        if (block.timestamp > deadline) revert Expired();
        if (requiresQueue(token, amount, relayerFee)) revert TimelockRequired();
        _checkWithdrawParams(to, relayer, relayerFee);
        (uint256 leaf, uint256 n) = _authorize(WITHDRAW, withdrawPayload(token, to, amount, relayer, relayerFee, deadline), sig);
        _payout(token, to, amount, relayer, relayerFee, leaf, n);
    }

    /// @notice Replace the key set. Signed with a leaf of the CURRENT set.
    function rotateRoot(bytes32 newRoot, bytes32 newPubSeed, bytes calldata sig) external nonReentrant {
        if (delay != 0) revert TimelockRequired();
        (uint256 leaf, uint256 n) = _authorize(ROTATE, rotatePayload(newRoot, newPubSeed), sig);
        _rotate(newRoot, newPubSeed, leaf, n);
    }

    /// @notice Set the timelock delay. Increasing is instant; decreasing must be queued while enabled.
    function setDelay(uint256 newDelay, bytes calldata sig) external nonReentrant {
        if (newDelay < delay) revert TimelockRequired();
        _authorize(SET_DELAY, keccak256(abi.encode(newDelay)), sig);
        _setDelay(newDelay);
    }

    /// @notice Set the instant-withdraw threshold of `token`. Lowering is instant; raising must be queued while enabled.
    function setThreshold(address token, uint256 newThreshold, bytes calldata sig) external nonReentrant {
        if (delay != 0 && newThreshold > threshold[token]) revert TimelockRequired();
        _authorize(SET_THRESHOLD, keccak256(abi.encode(token, newThreshold)), sig);
        threshold[token] = newThreshold;
        emit ThresholdChanged(token, newThreshold);
    }

    // ------------------------------------------------------------------ timelock queue
    function queueWithdraw(
        address token,
        address to,
        uint256 amount,
        address relayer,
        uint256 relayerFee,
        uint256 deadline,
        bytes calldata sig
    ) external nonReentrant returns (uint256 id) {
        if (block.timestamp > deadline) revert Expired();
        _checkWithdrawParams(to, relayer, relayerFee);
        id = _queue(WITHDRAW, withdrawPayload(token, to, amount, relayer, relayerFee, deadline), sig);
    }

    function queueRotate(bytes32 newRoot, bytes32 newPubSeed, bytes calldata sig) external nonReentrant returns (uint256 id) {
        id = _queue(ROTATE, rotatePayload(newRoot, newPubSeed), sig);
    }

    function queueSetDelay(uint256 newDelay, bytes calldata sig) external nonReentrant returns (uint256 id) {
        if (newDelay > MAX_DELAY) revert DelayTooLong();
        id = _queue(SET_DELAY, keccak256(abi.encode(newDelay)), sig);
    }

    function queueSetThreshold(address token, uint256 newThreshold, bytes calldata sig) external nonReentrant returns (uint256 id) {
        id = _queue(SET_THRESHOLD, keccak256(abi.encode(token, newThreshold)), sig);
    }

    /// @notice Cancel a queued operation. Always instant.
    function cancel(uint256 id, bytes calldata sig) external nonReentrant {
        if (pending[id].opHash == bytes32(0)) revert NotQueued();
        (uint256 leaf, uint256 n) = _authorize(CANCEL, keccak256(abi.encode(id)), sig);
        delete pending[id];
        emit Cancelled(id, leaf, n);
    }

    /// @notice Execute a queued withdrawal after its delay. Callable by anyone (it was signed at queue time).
    function executeWithdraw(
        uint256 id,
        address token,
        address to,
        uint256 amount,
        address relayer,
        uint256 relayerFee,
        uint256 deadline
    ) external nonReentrant {
        _consume(id, WITHDRAW, withdrawPayload(token, to, amount, relayer, relayerFee, deadline));
        _payout(token, to, amount, relayer, relayerFee, type(uint256).max, type(uint256).max);
    }

    function executeRotate(uint256 id, bytes32 newRoot, bytes32 newPubSeed) external nonReentrant {
        _consume(id, ROTATE, rotatePayload(newRoot, newPubSeed));
        _rotate(newRoot, newPubSeed, type(uint256).max, type(uint256).max);
    }

    function executeSetDelay(uint256 id, uint256 newDelay) external nonReentrant {
        _consume(id, SET_DELAY, keccak256(abi.encode(newDelay)));
        _setDelay(newDelay);
    }

    function executeSetThreshold(uint256 id, address token, uint256 newThreshold) external nonReentrant {
        _consume(id, SET_THRESHOLD, keccak256(abi.encode(token, newThreshold)));
        threshold[token] = newThreshold;
        emit ThresholdChanged(token, newThreshold);
    }

    // ------------------------------------------------------------------ internals
    /// @dev Verifies the WOTS+ signature over (tag, chainid, this, nonce, payload),
    ///      burns the leaf and bumps the nonce. Effects happen before any interaction.
    function _authorize(bytes32 tag, bytes32 payload, bytes calldata sig) internal returns (uint256 leaf, uint256 n) {
        n = nonce;
        bytes32 message = keccak256(abi.encode(tag, block.chainid, address(this), n, payload));
        bool ok;
        (ok, leaf) = WotsVerifier.verify(root, pubSeed, message, sig);
        if (!ok) revert InvalidSignature();
        uint256 slot = keySetIndex * 4 + (leaf >> 8);
        uint256 bit = 1 << (leaf & 255);
        uint256 word = _usedLeaves[slot];
        if (word & bit != 0) revert LeafAlreadyUsed(leaf);
        _usedLeaves[slot] = word | bit;
        nonce = n + 1;
    }

    function _queue(bytes32 innerTag, bytes32 innerPayload, bytes calldata sig) internal returns (uint256 id) {
        bytes32 opHash = keccak256(abi.encode(innerTag, innerPayload));
        (uint256 leaf, uint256 n) = _authorize(QUEUE, opHash, sig);
        id = pendingCount++;
        uint256 executeAfter = block.timestamp + delay;
        // forge-lint: disable-next-line(unsafe-typecast)
        pending[id] = Pending({opHash: opHash, executeAfter: uint64(executeAfter)}); // < 2^64 for any realistic timestamp + MAX_DELAY
        emit Queued(id, innerTag, innerPayload, executeAfter, leaf, n);
    }

    function _consume(uint256 id, bytes32 innerTag, bytes32 innerPayload) internal {
        Pending memory p = pending[id];
        if (p.opHash == bytes32(0)) revert NotQueued();
        if (p.opHash != keccak256(abi.encode(innerTag, innerPayload))) revert OpMismatch();
        if (block.timestamp < p.executeAfter) revert TooEarly();
        delete pending[id];
        emit Executed(id);
    }

    function _checkWithdrawParams(address to, address relayer, uint256 relayerFee) internal pure {
        if (to == address(0)) revert ZeroAddress();
        if (relayer == address(0) && relayerFee != 0) revert InvalidRelayer();
    }

    function _rotate(bytes32 newRoot, bytes32 newPubSeed, uint256 leaf, uint256 n) internal {
        if (newRoot == bytes32(0) || newPubSeed == bytes32(0)) revert InvalidKey();
        root = newRoot;
        pubSeed = newPubSeed;
        uint256 idx = keySetIndex + 1;
        keySetIndex = idx;
        emit Rotated(newRoot, newPubSeed, idx, leaf, n);
    }

    function _setDelay(uint256 newDelay) internal {
        if (newDelay > MAX_DELAY) revert DelayTooLong();
        delay = newDelay;
        emit DelayChanged(newDelay);
    }

    function _protocolFee(uint256 amount) internal view returns (uint256 fee, address recipient) {
        // Never let the factory block withdrawals: any failure means "no fee".
        try factory.feeBpsFor(address(this)) returns (uint256 bps) {
            if (bps > MAX_FEE_BPS) bps = MAX_FEE_BPS;
            if (bps == 0) return (0, address(0));
            try factory.feeRecipient() returns (address r) {
                if (r == address(0)) return (0, address(0));
                return ((amount * bps) / 10_000, r);
            } catch {
                return (0, address(0));
            }
        } catch {
            return (0, address(0));
        }
    }

    function _payout(address token, address to, uint256 amount, address relayer, uint256 relayerFee, uint256 leaf, uint256 n)
        internal
    {
        (uint256 fee, address recipient) = _protocolFee(amount);
        if (token == address(0)) {
            if (address(this).balance < amount + relayerFee) revert InsufficientBalance();
            if (fee != 0) {
                // Fee push is best-effort with a gas cap; a misbehaving recipient cannot block users.
                if (!_callNoReturn(recipient, fee, FEE_PUSH_GAS)) {
                    emit FeeSkipped(token, fee);
                    fee = 0;
                }
            }
            if (relayerFee != 0) _sendEth(relayer, relayerFee);
            _sendEth(to, amount - fee);
        } else {
            IERC20 t = IERC20(token);
            if (fee != 0 && !t.trySafeTransfer(recipient, fee)) {
                emit FeeSkipped(token, fee);
                fee = 0;
            }
            if (relayerFee != 0) t.safeTransfer(relayer, relayerFee);
            t.safeTransfer(to, amount - fee);
        }
        emit Withdrawn(token, to, amount, fee, relayer, relayerFee, leaf, n);
    }

    function _sendEth(address to, uint256 value) internal {
        if (!_callNoReturn(to, value, gasleft())) revert EthTransferFailed();
    }

    /// @dev ETH transfer that never copies returndata (no return-bomb).
    function _callNoReturn(address to, uint256 value, uint256 gasLimit) internal returns (bool ok) {
        assembly ("memory-safe") {
            ok := call(gasLimit, to, value, 0, 0, 0, 0)
        }
    }
}
