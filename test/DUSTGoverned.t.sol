// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {DUSTGoverned} from "../src/DUSTGoverned.sol";

/// @notice Proves the four governance properties of DUSTGoverned:
///  1. A single approval cannot mint (execute below threshold reverts,
///     and nothing was minted).
///  2. Two distinct signers' approvals reach the threshold and mint.
///  3. A non-signer's approval reverts.
///  4. Executing an already-executed proposal reverts (mint happens once).
contract DUSTGovernedTest is Test {
    DUSTGoverned internal token;
    address internal s1 = address(0xA11CE);
    address internal s2 = address(0xB0B);
    address internal s3 = address(0xCAFE);
    address internal outsider = address(0xDEAD);
    address internal holder = address(0x401D);

    function setUp() public {
        token = new DUSTGoverned(s1, s2, s3);
    }

    function _propose() internal returns (uint256 id) {
        vm.prank(s1);
        id = token.proposeMint(holder, 500 ether, "deposit-ref-0001");
    }

    function testSingleApprovalCannotMint() public {
        uint256 id = _propose();
        vm.prank(s1);
        token.approveMint(id);
        // One approval is below the 2-of-3 threshold: execution reverts…
        vm.prank(s1);
        vm.expectRevert("DUSTGoverned: below threshold");
        token.executeMint(id);
        // …and nothing was minted.
        assertEq(token.balanceOf(holder), 0);
        assertEq(token.totalSupply(), 0);
    }

    function testTwoDistinctApprovalsMint() public {
        uint256 id = _propose();
        vm.prank(s1);
        token.approveMint(id);
        vm.prank(s2);
        token.approveMint(id);
        vm.prank(s3);
        token.executeMint(id);
        assertEq(token.balanceOf(holder), 500 ether);
        assertEq(token.totalSupply(), 500 ether);
    }

    function testNonSignerApprovalReverts() public {
        uint256 id = _propose();
        vm.prank(outsider);
        vm.expectRevert("DUSTGoverned: not a signer");
        token.approveMint(id);
    }

    function testDoubleExecuteReverts() public {
        uint256 id = _propose();
        vm.prank(s1);
        token.approveMint(id);
        vm.prank(s2);
        token.approveMint(id);
        vm.prank(s1);
        token.executeMint(id);
        assertEq(token.balanceOf(holder), 500 ether);
        vm.prank(s2);
        vm.expectRevert("DUSTGoverned: already executed");
        token.executeMint(id);
        // Still minted exactly once.
        assertEq(token.balanceOf(holder), 500 ether);
    }

    function testSameSignerCannotApproveTwice() public {
        uint256 id = _propose();
        vm.prank(s1);
        token.approveMint(id);
        vm.prank(s1);
        vm.expectRevert("DUSTGoverned: already approved");
        token.approveMint(id);
    }
}
