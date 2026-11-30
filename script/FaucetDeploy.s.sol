// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {DustFaucet} from "../src/DustFaucet.sol";

contract FaucetDeploy is Script {
    function run() external returns (DustFaucet faucet) {
        address token = vm.envAddress("CM_TOKEN");
        address owner = vm.envAddress("CM_OWNER");
        uint256 drip = vm.envOr("CM_DRIP", uint256(10 ether));
        uint256 cooldown = vm.envOr("CM_COOLDOWN", uint256(1 hours));
        vm.startBroadcast();
        faucet = new DustFaucet(token, drip, cooldown, owner);
        vm.stopBroadcast();
    }
}
