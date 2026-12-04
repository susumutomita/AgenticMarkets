// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {VerifiedEscrow} from "../src/VerifiedEscrow.sol";

interface Vm {
    function deal(address recipient, uint256 amount) external;
    function prank(address sender) external;
    function warp(uint256 timestamp) external;
    function expectRevert(bytes4 selector) external;
}

contract VerifiedEscrowTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant BUYER = address(0xB01);
    address private constant WORKER = address(0xB02);
    address private constant REVIEWER = address(0xB03);
    bytes32 private constant ORDER = keccak256("report order");
    bytes32 private constant ARTIFACT = keccak256("report settings");
    VerifiedEscrow private escrow;
    uint64 private expiry;

    function setUp() public {
        vm.deal(BUYER, 1 ether);
        escrow = new VerifiedEscrow(REVIEWER);
        expiry = uint64(block.timestamp + 600);
    }

    function openJob() private returns (uint256) {
        vm.prank(BUYER);
        return escrow.open{value: 125}(WORKER, 150, expiry, ORDER);
    }

    function deliver(uint256 id) private {
        vm.prank(WORKER);
        escrow.deliver(id, ARTIFACT);
    }

    function testOnlyReviewCanReleaseAndItCannotPayTwice() public {
        uint256 id = openJob();
        deliver(id);
        vm.expectRevert(VerifiedEscrow.WrongActor.selector);
        vm.prank(WORKER);
        escrow.verdict(id, ARTIFACT, true);
        vm.expectRevert(VerifiedEscrow.WrongArtifact.selector);
        vm.prank(REVIEWER);
        escrow.verdict(id, ORDER, true);
        vm.prank(REVIEWER);
        escrow.verdict(id, ARTIFACT, true);
        assert(escrow.credit(WORKER) == 125);
        uint256 balance = WORKER.balance;
        vm.prank(WORKER);
        escrow.withdraw();
        assert(WORKER.balance == balance + 125 && escrow.credit(WORKER) == 0);
        vm.expectRevert(VerifiedEscrow.WrongState.selector);
        vm.prank(REVIEWER);
        escrow.verdict(id, ARTIFACT, true);
    }

    function testRejectAndExpireBothRefundBuyer() public {
        uint256 id = openJob();
        deliver(id);
        vm.prank(REVIEWER);
        escrow.verdict(id, ARTIFACT, false);
        assert(escrow.credit(BUYER) == 125 && escrow.credit(WORKER) == 0);
        uint256 expired = openJob();
        vm.warp(expiry);
        vm.prank(BUYER);
        escrow.refundExpired(expired);
        assert(escrow.credit(BUYER) == 250);
    }

    function testOverBudgetRevertsBeforeFunding() public {
        vm.expectRevert(VerifiedEscrow.BudgetExceeded.selector);
        vm.prank(BUYER);
        escrow.open{value: 125}(WORKER, 100, expiry, ORDER);
        assert(escrow.lastJob() == 0 && address(escrow).balance == 0);
    }
}
