// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {Cryptarketplace} from "../src/Cryptarketplace.sol";
import {DustFaucet} from "../src/DustFaucet.sol";

/// @title DeployBase — the Base opening deployment (token + faucet)
/// @notice Everything comes from the environment at runtime; no key, RPC
/// URL, or address is baked into this file:
///   CM_OWNER     — owner of both contracts (default: Anvil account #0,
///                  prototype only — always set it for Base).
///   CM_DRIP      — faucet drip in whole DUST (default 10).
///   CM_COOLDOWN  — faucet cooldown in seconds (default 3600).
/// The RPC URL and the deployer private key are supplied to forge itself
/// at run time (--rpc-url $BASE_RPC_URL --private-key $DEPLOYER_KEY);
/// see BASE-RUNBOOK.md.
///
/// Mainnet guard: this script REFUSES to run on Base mainnet (chain id
/// 8453) unless CONFIRM_MAINNET is set to "true" in the environment.
/// Base Sepolia (84532) and local chains need no confirmation.
contract DeployBase is Script {
    function run() external returns (Cryptarketplace token, DustFaucet faucet) {
        require(
            block.chainid != 8453 || vm.envOr("CONFIRM_MAINNET", false),
            "DeployBase: Base mainnet requires CONFIRM_MAINNET=true"
        );
        address owner = vm.envOr("CM_OWNER", address(0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266));
        uint256 drip = vm.envOr("CM_DRIP", uint256(10)) * 1 ether;
        uint256 cooldown = vm.envOr("CM_COOLDOWN", uint256(3600));

        vm.startBroadcast();
        token = new Cryptarketplace(owner);
        faucet = new DustFaucet(address(token), drip, cooldown, owner);
        vm.stopBroadcast();
    }
}
