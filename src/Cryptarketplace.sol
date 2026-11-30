// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Cryptarketplace Dust (DUST)
/// @notice Claim-ticket token for the dust-rail: issued by the operator against a
/// logged physical deposit, transferred when the underlying item changes hands
/// in situ, and burned on redemption. Mint authority stays with the operator
/// because new deposits mean new issuance; issuance discipline lives in the
/// deposit ledger, not in a supply cap.
contract Cryptarketplace is ERC20, ERC20Burnable, Ownable {
    constructor(address initialOwner)
        ERC20("Cryptarketplace", "DUST")
        Ownable(initialOwner)
    {}

    /// @notice Issue new dust. Operator only — call only against a logged deposit.
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}
