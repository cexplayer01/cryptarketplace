// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {Cryptarketplace} from "../src/Cryptarketplace.sol";
import {DustFaucet} from "../src/DustFaucet.sol";

/// @notice Item 7 (Besu, chain id 76141): deploy the DUST token, mint the
/// 1,000,000 DUST premine to the operator, deploy the three faucets and fund
/// each with 100,000 DUST from the operator.
/// OPERATOR IS A PUBLIC THROWAWAY TEST ACCOUNT (Foundry/Anvil dev account #0).
/// Test chain only — never a custody key, never real value.
contract DeployBesu is Script {
    address internal constant OPERATOR = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;

    function run() external {
        vm.startBroadcast();
        Cryptarketplace token = new Cryptarketplace(OPERATOR);
        token.mint(OPERATOR, 1_000_000 ether);

        DustFaucet mainFaucet = new DustFaucet(address(token), 10 ether, 3600, OPERATOR);
        DustFaucet dailyFaucet = new DustFaucet(address(token), 25 ether, 86400, OPERATOR);
        DustFaucet rapidFaucet = new DustFaucet(address(token), 5 ether, 600, OPERATOR);

        token.transfer(address(mainFaucet), 100_000 ether);
        token.transfer(address(dailyFaucet), 100_000 ether);
        token.transfer(address(rapidFaucet), 100_000 ether);
        vm.stopBroadcast();

        console.log("TOKEN", address(token));
        console.log("FAUCET_MAIN", address(mainFaucet));
        console.log("FAUCET_DAILY", address(dailyFaucet));
        console.log("FAUCET_RAPID", address(rapidFaucet));
    }
}
