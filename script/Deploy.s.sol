// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {Cryptarketplace} from "../src/Cryptarketplace.sol";

contract Deploy is Script {
    function run() external returns (Cryptarketplace token) {
        // Owner from CM_OWNER env; default is Anvil account #0 (prototype only).
        address owner = vm.envOr("CM_OWNER", address(0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266));
        vm.startBroadcast();
        token = new Cryptarketplace(owner);
        vm.stopBroadcast();
    }
}
