// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title DustFaucet
/// @notice The distribution end of the DOGE playbook, minus the silliness:
/// anyone with a wallet can claim a small drip of DUST, rate-limited by a
/// per-address cooldown. Seeding many wallets with dust is what turns a
/// token into a medium -- every drip is also an onboarding/signal event in
/// the dust-as-information system. The operator funds the faucet from the
/// premine float and can refill, retune, or drain it.
contract DustFaucet is Ownable {
    IERC20 public immutable token;
    uint256 public dripAmount;
    uint256 public cooldown;
    mapping(address => uint256) public lastClaim;

    event Drip(address indexed to, uint256 amount);
    event Retuned(uint256 dripAmount, uint256 cooldown);

    constructor(address token_, uint256 dripAmount_, uint256 cooldown_, address initialOwner)
        Ownable(initialOwner)
    {
        require(token_ != address(0), "DustFaucet: zero token");
        token = IERC20(token_);
        dripAmount = dripAmount_;
        cooldown = cooldown_;
    }

    /// @notice Claim one drip. Reverts while the caller's cooldown is running
    /// or when the faucet is dry.
    function claim() external {
        require(block.timestamp >= lastClaim[msg.sender] + cooldown, "DustFaucet: cooldown active");
        uint256 balance = token.balanceOf(address(this));
        require(balance >= dripAmount, "DustFaucet: dry");
        lastClaim[msg.sender] = block.timestamp;
        require(token.transfer(msg.sender, dripAmount), "DustFaucet: transfer failed");
        emit Drip(msg.sender, dripAmount);
    }

    /// @notice Seconds until `who` can claim again (0 = now).
    function claimableIn(address who) external view returns (uint256) {
        uint256 next = lastClaim[who] + cooldown;
        return block.timestamp >= next ? 0 : next - block.timestamp;
    }

    function retune(uint256 dripAmount_, uint256 cooldown_) external onlyOwner {
        dripAmount = dripAmount_;
        cooldown = cooldown_;
        emit Retuned(dripAmount_, cooldown_);
    }

    /// @notice Pull tokens back out (refill is just a plain transfer in).
    function withdraw(uint256 amount) external onlyOwner {
        require(token.transfer(owner(), amount), "DustFaucet: transfer failed");
    }
}
