// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PaymentProbe} from "../src/PaymentProbe.sol";

interface ProbeVm {
    function prank(address sender) external;
    function expectRevert(bytes calldata revertData) external;
}

contract PaymentProbeTest {
    ProbeVm private constant vm = ProbeVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant ACCOUNT = address(0xC01);
    address private constant MERCHANT = address(0xC02);
    address private constant OTHER = address(0xC03);
    uint256 private constant CAP = 100;
    PaymentProbe private probe;

    function setUp() public {
        address[] memory listed = new address[](1);
        listed[0] = MERCHANT;
        probe = new PaymentProbe(ACCOUNT, CAP, listed);
    }

    function testPayAcceptsOnlyTheAccountAListedMerchantAndTheCap() public {
        vm.expectRevert(abi.encodeWithSelector(PaymentProbe.NotAccount.selector, OTHER));
        vm.prank(OTHER);
        probe.pay(MERCHANT, 1, "order");
        vm.expectRevert(abi.encodeWithSelector(PaymentProbe.UnknownMerchant.selector, OTHER));
        vm.prank(ACCOUNT);
        probe.pay(OTHER, 1, "order");
        vm.expectRevert(abi.encodeWithSelector(PaymentProbe.OverCap.selector, CAP + 1, CAP));
        vm.prank(ACCOUNT);
        probe.pay(MERCHANT, CAP + 1, "order");
        vm.prank(ACCOUNT);
        probe.pay(MERCHANT, CAP, "order");
        assert(probe.paidTo(MERCHANT) == CAP);
    }

    function testPayLargeSkipsTheCapButKeepsTheAccountAndMerchantChecks() public {
        vm.expectRevert(abi.encodeWithSelector(PaymentProbe.NotAccount.selector, OTHER));
        vm.prank(OTHER);
        probe.payLarge(MERCHANT, CAP + 1, "order");
        vm.expectRevert(abi.encodeWithSelector(PaymentProbe.UnknownMerchant.selector, OTHER));
        vm.prank(ACCOUNT);
        probe.payLarge(OTHER, CAP + 1, "order");
        vm.prank(ACCOUNT);
        probe.payLarge(MERCHANT, CAP * 5, "order");
        assert(probe.paidTo(MERCHANT) == CAP * 5);
    }
}
