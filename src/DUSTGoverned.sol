// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {IDepositRegistry} from "./DepositRegistry.sol";

/// @title DUSTGoverned — DUST with 2-of-3 multi-party mint authority
/// @notice The prototype token (Cryptarketplace.sol) keeps mint authority
/// with a single operator key — DESIGN.md names that a single point the
/// design must grow out of. This contract is that growth, deployed
/// alongside, NOT swapped in: the live prototype token is untouched.
///
/// Three signers are fixed at deploy. A mint takes three explicit steps:
///   1. proposeMint(to, amount, ref) — any signer opens a proposal; the
///      ref ties the mint to its off-chain record (a deposit-ledger entry).
///      Proposing is NOT an approval.
///   2. approveMint(id) — signers approve, one approval per signer.
///   3. executeMint(id) — once approvals reach THRESHOLD (2), any signer
///      executes; the mint happens exactly once.
/// One signer alone can therefore never mint: not by proposing, not by
/// approving their own proposal, not by executing early.
///
/// DEPOSIT-BOUND PATH (added in the deposit-binding build): a signer may
/// instead open a proposal with proposeDepositMint(to, amount, depositId)
/// naming a deposit in the DepositRegistry wired via setRegistry. The
/// deposit must exist and be unconsumed when proposed, and executing the
/// proposal consumes it — one deposit backs exactly one mint. The plain
/// proposeMint path is unchanged and never touches the registry.
contract DUSTGoverned is ERC20, ERC20Burnable {
    uint256 public constant THRESHOLD = 2;

    address[3] public signers;
    mapping(address => bool) public isSigner;

    struct Proposal {
        address to;
        uint256 amount;
        string ref;
        uint8 approvals;
        bool executed;
        uint256 depositId;
        bool depositBound;
        mapping(address => bool) approvedBy;
    }

    Proposal[] private _proposals;

    /// @notice The deposit registry for deposit-bound mints. Wired once
    /// by a signer after deploy (setRegistry); the plain proposeMint
    /// path never touches it.
    IDepositRegistry public registry;

    event MintProposed(uint256 indexed id, address indexed proposer, address indexed to, uint256 amount, string ref);
    event MintApproved(uint256 indexed id, address indexed signer, uint8 approvals);
    event MintExecuted(uint256 indexed id, address indexed to, uint256 amount);
    event RegistrySet(address indexed registry);
    event DepositMintProposed(uint256 indexed id, uint256 indexed depositId, address indexed to, uint256 amount);

    modifier onlySigner() {
        require(isSigner[msg.sender], "DUSTGoverned: not a signer");
        _;
    }

    constructor(address signer1, address signer2, address signer3)
        ERC20("Cryptarketplace", "DUST")
    {
        require(signer1 != address(0) && signer2 != address(0) && signer3 != address(0),
            "DUSTGoverned: zero signer");
        require(signer1 != signer2 && signer1 != signer3 && signer2 != signer3,
            "DUSTGoverned: signers must be distinct");
        signers = [signer1, signer2, signer3];
        isSigner[signer1] = true;
        isSigner[signer2] = true;
        isSigner[signer3] = true;
    }

    function proposalCount() external view returns (uint256) {
        return _proposals.length;
    }

    function getProposal(uint256 id)
        external
        view
        returns (address to, uint256 amount, string memory ref, uint8 approvals, bool executed)
    {
        require(id < _proposals.length, "DUSTGoverned: no such proposal");
        Proposal storage p = _proposals[id];
        return (p.to, p.amount, p.ref, p.approvals, p.executed);
    }

    function hasApproved(uint256 id, address who) external view returns (bool) {
        require(id < _proposals.length, "DUSTGoverned: no such proposal");
        return _proposals[id].approvedBy[who];
    }

    /// @notice Wire the deposit registry. Signer only, one-time: the
    /// registry is part of the issuance discipline and is not meant to
    /// be swapped under live proposals.
    function setRegistry(address registry_) external onlySigner {
        require(address(registry) == address(0), "DUSTGoverned: registry already set");
        require(registry_ != address(0), "DUSTGoverned: zero registry");
        require(registry_.code.length > 0, "DUSTGoverned: registry has no code");
        registry = IDepositRegistry(registry_);
        emit RegistrySet(registry_);
    }

    /// @notice The deposit binding of a proposal (depositId, bound?).
    function getProposalDeposit(uint256 id) external view returns (uint256 depositId, bool depositBound) {
        require(id < _proposals.length, "DUSTGoverned: no such proposal");
        Proposal storage p = _proposals[id];
        return (p.depositId, p.depositBound);
    }

    /// @notice Open a DEPOSIT-BOUND mint proposal: the mint is backed by
    /// one registered deposit, named by id. The deposit must exist and
    /// must not already be consumed. At execution the deposit is
    /// consumed, so one deposit backs exactly one mint — a second
    /// proposal against the same deposit reverts at execution even if
    /// it was opened while the deposit was still fresh.
    function proposeDepositMint(address to, uint256 amount, uint256 depositId)
        external
        onlySigner
        returns (uint256 id)
    {
        require(address(registry) != address(0), "DUSTGoverned: registry not set");
        require(to != address(0), "DUSTGoverned: mint to zero");
        require(amount > 0, "DUSTGoverned: zero amount");
        require(registry.exists(depositId), "DUSTGoverned: no such deposit");
        require(!registry.isConsumed(depositId), "DUSTGoverned: deposit already consumed");
        id = _proposals.length;
        Proposal storage p = _proposals.push();
        p.to = to;
        p.amount = amount;
        p.ref = registry.serialOf(depositId);
        p.depositId = depositId;
        p.depositBound = true;
        emit DepositMintProposed(id, depositId, to, amount);
        emit MintProposed(id, msg.sender, to, amount, p.ref);
    }

    /// @notice Open a mint proposal. Does not approve it.
    function proposeMint(address to, uint256 amount, string calldata ref)
        external
        onlySigner
        returns (uint256 id)
    {
        require(to != address(0), "DUSTGoverned: mint to zero");
        require(amount > 0, "DUSTGoverned: zero amount");
        id = _proposals.length;
        Proposal storage p = _proposals.push();
        p.to = to;
        p.amount = amount;
        p.ref = ref;
        emit MintProposed(id, msg.sender, to, amount, ref);
    }

    /// @notice Approve a proposal. One approval per signer; a second
    /// approval from the same signer reverts.
    function approveMint(uint256 id) external onlySigner {
        require(id < _proposals.length, "DUSTGoverned: no such proposal");
        Proposal storage p = _proposals[id];
        require(!p.executed, "DUSTGoverned: already executed");
        require(!p.approvedBy[msg.sender], "DUSTGoverned: already approved");
        p.approvedBy[msg.sender] = true;
        p.approvals += 1;
        emit MintApproved(id, msg.sender, p.approvals);
    }

    /// @notice Execute a proposal that has reached the threshold. Mints
    /// exactly once; a second execution reverts.
    function executeMint(uint256 id) external onlySigner {
        require(id < _proposals.length, "DUSTGoverned: no such proposal");
        Proposal storage p = _proposals[id];
        require(!p.executed, "DUSTGoverned: already executed");
        require(p.approvals >= THRESHOLD, "DUSTGoverned: below threshold");
        p.executed = true;
        if (p.depositBound) {
            // Consume BEFORE minting: if the deposit was already
            // consumed by another executed proposal, consume() reverts
            // and the whole execution reverts — one deposit, one mint.
            registry.consume(p.depositId);
        }
        _mint(p.to, p.amount);
        emit MintExecuted(id, p.to, p.amount);
    }
}
