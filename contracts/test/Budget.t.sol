// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Budget} from "../src/Budget.sol";
import {DemoToken} from "../src/DemoToken.sol";

interface BudgetVm {
    function prank(address sender) external;
    function warp(uint256 timestamp) external;
    function expectRevert(bytes calldata revertData) external;
}

contract BudgetTest {
    BudgetVm private constant vm = BudgetVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant ACCOUNT = address(0xD01);
    address private constant MERCHANT = address(0xD02);
    address private constant STRANGER = address(0xD03);
    uint256 private constant SUPPLY = 1_000_000;
    uint256 private constant CAP = 100;
    uint256 private constant PERIOD_CAP = 150;
    uint256 private constant PERIOD = 1 days;
    DemoToken private token;
    Budget private budget;

    function setUp() public {
        token = new DemoToken(ACCOUNT, SUPPLY);
        budget = newBudget(address(token), CAP, PERIOD_CAP, PERIOD);
        vm.prank(ACCOUNT);
        token.approve(address(budget), type(uint256).max);
    }

    function newBudget(address asset, uint256 cap, uint256 periodCap, uint256 period) private returns (Budget) {
        address[] memory listed = new address[](1);
        listed[0] = MERCHANT;
        return new Budget(ACCOUNT, asset, cap, periodCap, period, listed);
    }

    function pay(uint256 amount, bytes32 orderId) private {
        vm.prank(ACCOUNT);
        budget.pay(MERCHANT, amount, orderId);
    }

    function testPayMovesFundsFromTheAccountWithinBothCaps() public {
        pay(60, "first");
        assert(token.balanceOf(MERCHANT) == 60);
        assert(token.balanceOf(ACCOUNT) == SUPPLY - 60);
        assert(budget.settled("first"));
        assert(budget.spentThisPeriod() == 60);
        assert(budget.remainingThisPeriod() == PERIOD_CAP - 60);
        assert(token.allowance(ACCOUNT, address(budget)) == type(uint256).max);
    }

    function testPayRefusesOtherCallersUnknownMerchantsZeroOverCapAndRepeatedOrders() public {
        vm.expectRevert(abi.encodeWithSelector(Budget.NotAccount.selector, STRANGER));
        vm.prank(STRANGER);
        budget.pay(MERCHANT, 1, "order");
        vm.expectRevert(abi.encodeWithSelector(Budget.UnknownMerchant.selector, STRANGER));
        vm.prank(ACCOUNT);
        budget.pay(STRANGER, 1, "order");
        vm.expectRevert(abi.encodeWithSelector(Budget.ZeroAmount.selector));
        vm.prank(ACCOUNT);
        budget.pay(MERCHANT, 0, "order");
        vm.expectRevert(abi.encodeWithSelector(Budget.OverCap.selector, CAP + 1, CAP));
        vm.prank(ACCOUNT);
        budget.pay(MERCHANT, CAP + 1, "order");
        pay(CAP, "order");
        vm.expectRevert(abi.encodeWithSelector(Budget.OrderAlreadySettled.selector, bytes32("order")));
        vm.prank(ACCOUNT);
        budget.pay(MERCHANT, 1, "order");
        assert(token.balanceOf(MERCHANT) == CAP);
    }

    function testPeriodCapStopsTheAgentUntilTheNextPeriod() public {
        uint256 start = budget.startTime();
        pay(CAP, "a");
        vm.expectRevert(abi.encodeWithSelector(Budget.OverPeriodCap.selector, CAP, 60, PERIOD_CAP));
        vm.prank(ACCOUNT);
        budget.pay(MERCHANT, 60, "b");
        pay(PERIOD_CAP - CAP, "c");
        assert(budget.remainingThisPeriod() == 0);
        vm.warp(start + PERIOD - 1);
        assert(budget.spentThisPeriod() == PERIOD_CAP);
        vm.warp(start + PERIOD);
        assert(budget.currentPeriodStart() == start + PERIOD);
        assert(budget.spentThisPeriod() == 0);
        pay(CAP, "d");
        assert(budget.spentInPeriod() == CAP);
        assert(budget.spentPeriodStart() == start + PERIOD);
        vm.warp(start + 3 * PERIOD + 5);
        assert(budget.currentPeriodStart() == start + 3 * PERIOD);
        assert(budget.remainingThisPeriod() == PERIOD_CAP);
    }

    function testPayLargeSkipsBothCapsButKeepsTheOtherChecks() public {
        vm.prank(ACCOUNT);
        budget.payLarge(MERCHANT, 500, "large");
        assert(token.balanceOf(MERCHANT) == 500);
        assert(budget.spentThisPeriod() == 0);
        vm.expectRevert(abi.encodeWithSelector(Budget.NotAccount.selector, STRANGER));
        vm.prank(STRANGER);
        budget.payLarge(MERCHANT, 500, "other");
        vm.expectRevert(abi.encodeWithSelector(Budget.UnknownMerchant.selector, STRANGER));
        vm.prank(ACCOUNT);
        budget.payLarge(STRANGER, 500, "other");
        vm.expectRevert(abi.encodeWithSelector(Budget.ZeroAmount.selector));
        vm.prank(ACCOUNT);
        budget.payLarge(MERCHANT, 0, "other");
        vm.expectRevert(abi.encodeWithSelector(Budget.OrderAlreadySettled.selector, bytes32("large")));
        vm.prank(ACCOUNT);
        budget.pay(MERCHANT, 1, "large");
    }

    function testAFailedTransferUndoesThePayment() public {
        Budget unapproved = newBudget(address(token), CAP, PERIOD_CAP, PERIOD);
        vm.expectRevert(abi.encodeWithSelector(Budget.TransferFailed.selector));
        vm.prank(ACCOUNT);
        unapproved.pay(MERCHANT, 10, "order");
        assert(!unapproved.settled("order"));
        assert(unapproved.spentThisPeriod() == 0);
        assert(token.balanceOf(MERCHANT) == 0);
    }

    function testATokenThatReturnsFalseCountsAsAFailedTransfer() public {
        Budget refused = newBudget(address(new FalseToken()), CAP, PERIOD_CAP, PERIOD);
        vm.expectRevert(abi.encodeWithSelector(Budget.TransferFailed.selector));
        vm.prank(ACCOUNT);
        refused.payLarge(MERCHANT, 10, "order");
    }

    function testATokenThatReturnsNothingStillPays() public {
        SilentToken silent = new SilentToken();
        Budget quiet = newBudget(address(silent), CAP, PERIOD_CAP, PERIOD);
        vm.prank(ACCOUNT);
        quiet.pay(MERCHANT, 10, "order");
        assert(silent.moved() == 10);
    }

    function testTheConstructorRejectsRulesThatCannotWork() public {
        address[] memory listed = new address[](1);
        listed[0] = MERCHANT;
        address asset = address(token);
        vm.expectRevert(abi.encodeWithSelector(Budget.InvalidRules.selector));
        new Budget(address(0), asset, CAP, PERIOD_CAP, PERIOD, listed);
        vm.expectRevert(abi.encodeWithSelector(Budget.InvalidRules.selector));
        new Budget(ACCOUNT, STRANGER, CAP, PERIOD_CAP, PERIOD, listed);
        vm.expectRevert(abi.encodeWithSelector(Budget.InvalidRules.selector));
        new Budget(ACCOUNT, asset, 0, PERIOD_CAP, PERIOD, listed);
        vm.expectRevert(abi.encodeWithSelector(Budget.InvalidRules.selector));
        new Budget(ACCOUNT, asset, CAP, CAP - 1, PERIOD, listed);
        vm.expectRevert(abi.encodeWithSelector(Budget.InvalidRules.selector));
        new Budget(ACCOUNT, asset, CAP, PERIOD_CAP, 0, listed);
        listed[0] = address(0);
        vm.expectRevert(abi.encodeWithSelector(Budget.InvalidRules.selector));
        new Budget(ACCOUNT, asset, CAP, PERIOD_CAP, PERIOD, listed);
    }
}

contract FalseToken {
    function transferFrom(address, address, uint256) external pure returns (bool) {
        return false;
    }
}

/// @dev Some deployed tokens return no value from transferFrom; Budget must still accept them.
contract SilentToken {
    uint256 public moved;

    function transferFrom(address, address, uint256 amount) external {
        moved += amount;
    }
}
