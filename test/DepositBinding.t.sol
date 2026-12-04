// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {DUSTGoverned} from "../src/DUSTGoverned.sol";
import {DepositRegistry} from "../src/DepositRegistry.sol";

/// @notice Deposit-binding proofs (build run 2, item 8):
///  1. the deposit-bound path refuses a deposit that does not exist;
///  2. a governed mint against a fresh deposit succeeds after 2-of-3
///     approval and consumes the deposit;
///  3. a second mint against the same deposit reverts — both at propose
///     time (after consumption) and at execute time (two live proposals
///     racing one deposit);
///  4. an unregistered counter cannot register a deposit;
///  5. only the named consumer can consume a deposit.
contract DepositBindingTest is Test {
    address internal signer1 = address(0xA11CE);
    address internal signer2 = address(0xB0B);
    address internal signer3 = address(0xCAFE);
    address internal counter = address(0xC0FFEE);
    address internal stranger = address(0xBAD);
    address internal holder = address(0x901);

    DepositRegistry internal registry;
    DUSTGoverned internal token;

    bytes32 internal constant PHOTO = keccak256("mock-photo-bytes");

    function setUp() public {
        registry = new DepositRegistry(address(this));
        token = new DUSTGoverned(signer1, signer2, signer3);
        registry.setCounter(counter, true);
        registry.setConsumer(address(token));
        vm.prank(signer1);
        token.setRegistry(address(registry));
    }

    function _register() internal returns (uint256 id) {
        vm.prank(counter);
        id = registry.registerDeposit(
            "MOCK-AG-0001", "silver round", 31, 9990, PHOTO, "counter-van-daele"
        );
    }

    function _approveAndExecute(uint256 proposalId) internal {
        vm.prank(signer1);
        token.approveMint(proposalId);
        vm.prank(signer2);
        token.approveMint(proposalId);
        vm.prank(signer3);
        token.executeMint(proposalId);
    }

    // 4. An unregistered counter cannot register a deposit.
    function testUnregisteredCounterCannotRegister() public {
        vm.prank(stranger);
        vm.expectRevert("DepositRegistry: not an authorized counter");
        registry.registerDeposit("X-1", "silver round", 31, 9990, PHOTO, "counter-x");
    }

    // Registry happy path + record shape.
    function testAuthorizedCounterRegisters() public {
        uint256 id = _register();
        assertEq(id, 0);
        assertEq(registry.depositCount(), 1);
        (string memory serial, , , , , , address by, , bool consumed) = registry.getDeposit(id);
        assertEq(serial, "MOCK-AG-0001");
        assertEq(by, counter);
        assertFalse(consumed);
    }

    // 1. The deposit-bound path refuses a deposit that does not exist.
    function testProposeMintWithoutDepositReverts() public {
        vm.prank(signer1);
        vm.expectRevert("DUSTGoverned: no such deposit");
        token.proposeDepositMint(holder, 100 ether, 999);
    }

    // 2. A governed mint against a fresh deposit succeeds after 2-of-3
    //    approval, and the deposit is consumed by the execution.
    function testDepositBoundMintSucceeds() public {
        uint256 depositId = _register();
        vm.prank(signer1);
        uint256 pid = token.proposeDepositMint(holder, 250 ether, depositId);
        (uint256 boundId, bool bound) = token.getProposalDeposit(pid);
        assertEq(boundId, depositId);
        assertTrue(bound);
        _approveAndExecute(pid);
        assertEq(token.balanceOf(holder), 250 ether);
        assertTrue(registry.isConsumed(depositId));
    }

    // 3a. After consumption, proposing against the same deposit reverts.
    function testSecondProposeAfterConsumptionReverts() public {
        uint256 depositId = _register();
        vm.prank(signer1);
        uint256 pid = token.proposeDepositMint(holder, 250 ether, depositId);
        _approveAndExecute(pid);
        vm.prank(signer2);
        vm.expectRevert("DUSTGoverned: deposit already consumed");
        token.proposeDepositMint(holder, 250 ether, depositId);
    }

    // 3b. Two live proposals race one deposit: the first execution
    //     consumes it, the second execution reverts and mints nothing.
    function testSecondExecuteSameDepositReverts() public {
        uint256 depositId = _register();
        vm.prank(signer1);
        uint256 pidA = token.proposeDepositMint(holder, 100 ether, depositId);
        vm.prank(signer2);
        uint256 pidB = token.proposeDepositMint(holder, 100 ether, depositId);
        _approveAndExecute(pidA);
        assertEq(token.balanceOf(holder), 100 ether);
        vm.prank(signer1);
        token.approveMint(pidB);
        vm.prank(signer2);
        token.approveMint(pidB);
        vm.prank(signer3);
        vm.expectRevert("DepositRegistry: deposit already consumed");
        token.executeMint(pidB);
        assertEq(token.balanceOf(holder), 100 ether);
    }

    // 5. Only the named consumer (the token) can consume a deposit.
    function testNonConsumerCannotConsume() public {
        uint256 depositId = _register();
        vm.expectRevert("DepositRegistry: not the consumer");
        registry.consume(depositId);
    }

    // The plain (non-deposit) governed path still works untouched.
    function testPlainGovernedMintStillWorks() public {
        vm.prank(signer1);
        uint256 pid = token.proposeMint(holder, 10 ether, "float");
        _approveAndExecute(pid);
        assertEq(token.balanceOf(holder), 10 ether);
    }
}
