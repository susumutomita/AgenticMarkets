// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {DemoReward} from "../src/DemoReward.sol";

interface RewardVm {
    function prank(address sender) external;
    function expectRevert(bytes4 selector) external;
}

contract DemoRewardTest {
    RewardVm private constant vm = RewardVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant ACCOUNT = address(0xC01);
    address private constant WORKER = address(0xC02);
    address private constant OTHER = address(0xC03);
    DemoReward private reward;

    function setUp() public {
        reward = new DemoReward(ACCOUNT, WORKER, 125, keccak256("report artifact"));
    }

    function testTreasuryPaysOnlyQuotedAmountToWorkerOnce() public {
        vm.expectRevert(DemoReward.InvalidReward.selector);
        vm.prank(OTHER);
        reward.transfer(WORKER, 125);
        vm.expectRevert(DemoReward.InvalidReward.selector);
        vm.prank(ACCOUNT);
        reward.transfer(OTHER, 125);
        vm.expectRevert(DemoReward.InvalidReward.selector);
        vm.prank(ACCOUNT);
        reward.transfer(WORKER, 124);
        vm.prank(ACCOUNT);
        assert(reward.transfer(WORKER, 125));
        vm.expectRevert(DemoReward.InvalidReward.selector);
        vm.prank(ACCOUNT);
        reward.transfer(WORKER, 125);
        assert(reward.balanceOf(ACCOUNT) == 0);
        assert(reward.balanceOf(WORKER) == 125);
    }
}
