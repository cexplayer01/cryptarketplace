// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {DepositRegistry} from "../src/DepositRegistry.sol";
import {DUSTGoverned} from "../src/DUSTGoverned.sol";

/// @notice Item 8 (Besu, chain id 76141): deploy the DepositRegistry and
/// the governed DUST token, and wire them together:
///   registry.setCounter(COUNTER, true)
///   registry.setConsumer(token)
///   token.setRegistry(registry)   (by a signer)
/// ALL ACCOUNTS ARE PUBLIC THROWAWAY TEST ACCOUNTS (Foundry/Anvil dev
/// accounts #0-#4, keys are the well-known published ones). Test chain
/// only — never custody keys, never real value.
contract DeployDeposit is Script {
    // Anvil/Foundry public dev keys — throwaway, published, test only.
    uint256 internal constant K0 = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 internal constant K1 = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;
    uint256 internal constant K2 = 0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a;

    address internal constant A0 = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;
    address internal constant A1 = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;
    address internal constant A2 = 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC;
    address internal constant COUNTER = 0x90F79bf6EB2c4f870365E785982E1f101E93b906;

    function run() external {
        vm.startBroadcast(K0);
        DepositRegistry registry = new DepositRegistry(A0);
        registry.setCounter(COUNTER, true);
        DUSTGoverned token = new DUSTGoverned(A0, A1, A2);
        registry.setConsumer(address(token));
        vm.stopBroadcast();

        vm.startBroadcast(K0); // A0 is signer 1 — wiring is a signer act
        token.setRegistry(address(registry));
        vm.stopBroadcast();

        console.log("REGISTRY", address(registry));
        console.log("GOVERNED_TOKEN", address(token));
    }
}
