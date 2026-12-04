// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {DUSTGoverned} from "../src/DUSTGoverned.sol";
import {DepositRegistry} from "../src/DepositRegistry.sol";
import {DustFaucet} from "../src/DustFaucet.sol";

/// @notice Exploit tests for the 2026-12-04 hardening run (Workstream B).
/// Each test asserts the exploit is BLOCKED (the attack call reverts).
/// Against the PRE-hardening sources every test here FAILS, because the
/// attack call succeeds — that failure is the evidence the hole existed.
/// Against the hardened sources all four pass.
contract HardeningTest is Test {
    address internal signer1 = address(0xA11CE);
    address internal signer2 = address(0xB0B);
    address internal signer3 = address(0xCAFE);
    address internal counter = address(0xC0FFEE);

    DepositRegistry internal registry;
    DUSTGoverned internal token;

    bytes32 internal constant PHOTO = keccak256("mock-photo-bytes");

    function setUp() public {
        registry = new DepositRegistry(address(this));
        token = new DUSTGoverned(signer1, signer2, signer3);
        registry.setCounter(counter, true);
    }

    // A-03: the same serial must not be registrable twice — a duplicate
    // registration is a second deposit record for one physical item,
    // each able to back its own mint.
    function testA03_DuplicateSerialReverts() public {
        vm.prank(counter);
        registry.registerDeposit("MOCK-AG-0001", "silver round", 31, 9990, PHOTO, "counter-1");
        vm.prank(counter);
        vm.expectRevert("DepositRegistry: serial already registered");
        registry.registerDeposit("MOCK-AG-0001", "silver round", 31, 9990, PHOTO, "counter-1");
        assertEq(registry.depositCount(), 1);
    }

    // A-07: setRegistry must reject a codeless (EOA) address — accepting
    // one burns the one-time registry slot and bricks the deposit path.
    function testA07_SetRegistryEoaReverts() public {
        address eoa = address(0xE0A);
        assertEq(eoa.code.length, 0);
        vm.prank(signer1);
        vm.expectRevert("DUSTGoverned: registry has no code");
        token.setRegistry(eoa);
        assertEq(address(token.registry()), address(0));
    }

    // A-09: a zero-purity deposit (no fine content at all) must not be
    // registrable.
    function testA09_ZeroPurityReverts() public {
        vm.prank(counter);
        vm.expectRevert("DepositRegistry: purity required");
        registry.registerDeposit("MOCK-AG-0002", "silver round", 31, 0, PHOTO, "counter-1");
        assertEq(registry.depositCount(), 0);
    }

    // A-10: a faucet constructed with a zero token address is permanently
    // bricked (token is immutable) — deployment must revert instead.
    function testA10_FaucetZeroTokenReverts() public {
        vm.expectRevert("DustFaucet: zero token");
        new DustFaucet(address(0), 100, 600, address(this));
    }
}
