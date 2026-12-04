// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title DepositRegistry — the on-chain deposit ledger for Cryptarketplace
/// @notice Tokens are issued against logged physical deposits (the
/// dust-rail design: serial-level records at licensed counters). This
/// registry is that log, kept separate from the token on purpose: the
/// token stays a simple governed ERC-20, and the issuance discipline
/// lives here, where anyone can count deposits against mints.
///
/// A deposit is registered by an AUTHORIZED COUNTER address (a licensed
/// counter's wallet). The photo of the item never goes on-chain — only
/// its SHA-256 hash (photoHash, bytes32); the photo itself lives
/// off-chain, and the hash is what makes a substituted photo detectable.
///
/// One deposit backs exactly one mint: the token contract (the
/// CONSUMER) marks a deposit consumed when a deposit-bound mint
/// executes, and consume() reverts on an already-consumed deposit, so
/// a second mint against the same deposit cannot execute.
interface IDepositRegistry {
    function exists(uint256 depositId) external view returns (bool);
    function isConsumed(uint256 depositId) external view returns (bool);
    function serialOf(uint256 depositId) external view returns (string memory);
    function consume(uint256 depositId) external;
}

contract DepositRegistry is Ownable, IDepositRegistry {
    struct Deposit {
        string serial;
        string itemType;
        uint256 weightGrams;
        uint256 purityBps; // fine content in basis points: 9990 = .999 fine
        bytes32 photoHash;
        string counterId;
        address registeredBy;
        uint256 registeredAt;
        bool consumed;
    }

    Deposit[] private _deposits;

    /// @notice Counter addresses authorized to register deposits.
    mapping(address => bool) public isCounter;

    /// @notice Serials already registered, keyed by keccak256(serial).
    /// Hardening (A-03): one physical item — one serial — can be
    /// registered exactly once, so a duplicate registration cannot
    /// back a second mint.
    mapping(bytes32 => bool) public serialSeen;

    /// @notice The one contract allowed to consume deposits (the
    /// governed token). Set by the owner after both contracts deploy.
    address public consumer;

    event CounterAuthorized(address indexed counter, bool authorized);
    event ConsumerSet(address indexed consumer);
    event DepositRegistered(
        uint256 indexed id,
        string serial,
        string counterId,
        address indexed registeredBy
    );
    event DepositConsumed(uint256 indexed id);

    modifier onlyCounter() {
        require(isCounter[msg.sender], "DepositRegistry: not an authorized counter");
        _;
    }

    constructor(address initialOwner) Ownable(initialOwner) {}

    /// @notice Authorize or de-authorize a counter wallet. Owner only.
    function setCounter(address counter, bool authorized) external onlyOwner {
        require(counter != address(0), "DepositRegistry: zero counter");
        isCounter[counter] = authorized;
        emit CounterAuthorized(counter, authorized);
    }

    /// @notice Name the token contract that may consume deposits.
    /// Owner only; may be re-pointed (e.g. at a redeploy) — the deposit
    /// history itself never moves.
    function setConsumer(address consumer_) external onlyOwner {
        require(consumer_ != address(0), "DepositRegistry: zero consumer");
        consumer = consumer_;
        emit ConsumerSet(consumer_);
    }

    /// @notice Log a physical deposit. Authorized counters only.
    /// @return id The deposit id (sequential, from 0).
    function registerDeposit(
        string calldata serial,
        string calldata itemType,
        uint256 weightGrams,
        uint256 purityBps,
        bytes32 photoHash,
        string calldata counterId
    ) external onlyCounter returns (uint256 id) {
        require(bytes(serial).length > 0, "DepositRegistry: serial required");
        bytes32 serialHash = keccak256(bytes(serial));
        require(!serialSeen[serialHash], "DepositRegistry: serial already registered");
        require(weightGrams > 0, "DepositRegistry: weight required");
        require(purityBps > 0, "DepositRegistry: purity required");
        require(purityBps <= 10000, "DepositRegistry: purity over 100%");
        require(photoHash != bytes32(0), "DepositRegistry: photo hash required");
        serialSeen[serialHash] = true;
        id = _deposits.length;
        Deposit storage d = _deposits.push();
        d.serial = serial;
        d.itemType = itemType;
        d.weightGrams = weightGrams;
        d.purityBps = purityBps;
        d.photoHash = photoHash;
        d.counterId = counterId;
        d.registeredBy = msg.sender;
        d.registeredAt = block.timestamp;
        d.consumed = false;
        emit DepositRegistered(id, serial, counterId, msg.sender);
    }

    function depositCount() external view returns (uint256) {
        return _deposits.length;
    }

    function getDeposit(uint256 id)
        external
        view
        returns (
            string memory serial,
            string memory itemType,
            uint256 weightGrams,
            uint256 purityBps,
            bytes32 photoHash,
            string memory counterId,
            address registeredBy,
            uint256 registeredAt,
            bool consumed
        )
    {
        require(id < _deposits.length, "DepositRegistry: no such deposit");
        Deposit storage d = _deposits[id];
        return (
            d.serial,
            d.itemType,
            d.weightGrams,
            d.purityBps,
            d.photoHash,
            d.counterId,
            d.registeredBy,
            d.registeredAt,
            d.consumed
        );
    }

    function exists(uint256 depositId) external view override returns (bool) {
        return depositId < _deposits.length;
    }

    function isConsumed(uint256 depositId) external view override returns (bool) {
        require(depositId < _deposits.length, "DepositRegistry: no such deposit");
        return _deposits[depositId].consumed;
    }

    function serialOf(uint256 depositId) external view override returns (string memory) {
        require(depositId < _deposits.length, "DepositRegistry: no such deposit");
        return _deposits[depositId].serial;
    }

    /// @notice Mark a deposit as backing a mint. Consumer only; reverts
    /// if the deposit does not exist or was already consumed — this is
    /// the one-deposit-one-mint enforcement point.
    function consume(uint256 depositId) external override {
        require(msg.sender == consumer, "DepositRegistry: not the consumer");
        require(depositId < _deposits.length, "DepositRegistry: no such deposit");
        Deposit storage d = _deposits[depositId];
        require(!d.consumed, "DepositRegistry: deposit already consumed");
        d.consumed = true;
        emit DepositConsumed(depositId);
    }
}
