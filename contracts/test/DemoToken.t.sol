// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {DemoToken} from "../src/DemoToken.sol";

interface TokenVm {
    function prank(address sender) external;
    function expectRevert(bytes calldata revertData) external;
}

contract DemoTokenTest {
    TokenVm private constant vm = TokenVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant HOLDER = address(0xE01);
    address private constant SPENDER = address(0xE02);
    address private constant RECEIVER = address(0xE03);
    DemoToken private token;

    function setUp() public {
        token = new DemoToken(HOLDER, 1_000);
    }

    function testTheHolderGetsTheWholeSupplyAndCanTransfer() public {
        assert(token.totalSupply() == 1_000);
        assert(token.decimals() == 6);
        vm.prank(HOLDER);
        assert(token.transfer(RECEIVER, 300));
        assert(token.balanceOf(HOLDER) == 700);
        assert(token.balanceOf(RECEIVER) == 300);
        vm.expectRevert(abi.encodeWithSelector(DemoToken.InsufficientBalance.selector, RECEIVER, 300, 301));
        vm.prank(RECEIVER);
        token.transfer(HOLDER, 301);
    }

    function testTransferFromSpendsAFiniteAllowanceAndKeepsAnUnlimitedOne() public {
        vm.prank(HOLDER);
        token.approve(SPENDER, 100);
        vm.prank(SPENDER);
        assert(token.transferFrom(HOLDER, RECEIVER, 60));
        assert(token.allowance(HOLDER, SPENDER) == 40);
        vm.expectRevert(abi.encodeWithSelector(DemoToken.InsufficientAllowance.selector, SPENDER, 40, 41));
        vm.prank(SPENDER);
        token.transferFrom(HOLDER, RECEIVER, 41);
        vm.prank(HOLDER);
        token.approve(SPENDER, type(uint256).max);
        vm.prank(SPENDER);
        token.transferFrom(HOLDER, RECEIVER, 100);
        assert(token.allowance(HOLDER, SPENDER) == type(uint256).max);
        assert(token.balanceOf(RECEIVER) == 160);
    }
}
