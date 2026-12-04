// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {DepositRegistry} from "../src/DepositRegistry.sol";
import {DUSTGoverned} from "../src/DUSTGoverned.sol";

/// @notice Item 8 end-to-end on Besu (chain 76141): one MOCK deposit
/// (serial MOCK-AG-0001, explicitly a mock record — no real item) is
/// registered by the counter, then a governed deposit-bound mint of
/// 250 DUST is proposed, approved by 2 of 3 signers, and executed to
/// the holder. Addresses come from env: CM_REGISTRY, CM_TOKEN.
/// ALL ACCOUNTS ARE PUBLIC THROWAWAY TEST ACCOUNTS (Anvil dev keys).
contract E2EDeposit is Script {
    uint256 internal constant K0 = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 internal constant K1 = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;
    uint256 internal constant K3 = 0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6;

    address internal constant HOLDER = 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65;

    function run() external {
        DepositRegistry registry = DepositRegistry(vm.envAddress("CM_REGISTRY"));
        DUSTGoverned token = DUSTGoverned(vm.envAddress("CM_TOKEN"));
        bytes32 photoHash = sha256(bytes("MOCK PHOTO - MOCK-AG-0001 - not a real item photo"));

        vm.startBroadcast(K3); // counter registers the mock deposit
        uint256 depositId = registry.registerDeposit(
            "MOCK-AG-0001", "silver round (MOCK)", 31, 9990, photoHash, "counter-van-daele"
        );
        vm.stopBroadcast();
        console.log("DEPOSIT_ID", depositId);

        vm.startBroadcast(K0); // signer 1 proposes the deposit-bound mint
        uint256 pid = token.proposeDepositMint(HOLDER, 250 ether, depositId);
        vm.stopBroadcast();
        console.log("PROPOSAL_ID", pid);

        vm.startBroadcast(K0);
        token.approveMint(pid);
        vm.stopBroadcast();

        vm.startBroadcast(K1); // signer 2 approves — threshold reached
        token.approveMint(pid);
        vm.stopBroadcast();

        vm.startBroadcast(K0);
        token.executeMint(pid);
        vm.stopBroadcast();

        console.log("HOLDER_BALANCE", token.balanceOf(HOLDER));
        console.log("DEPOSIT_CONSUMED", registry.isConsumed(depositId));
    }
}
