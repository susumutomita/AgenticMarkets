// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Investigation B target: the smallest payment contract a governed account can call.
/// @dev `pay` enforces the merchant list and a per-payment cap. `payLarge` enforces the merchant
///      list only, so the account's hold-and-approve flow is its gate. Records amounts, moves no funds.
///      This is a probe for `demo/bloxchain/investigate-b.mjs`, not the production Budget contract.
contract PaymentProbe {
    address public immutable account;
    uint256 public immutable perPaymentCap;
    mapping(address => bool) public merchants;
    mapping(address => uint256) public paidTo;

    error NotAccount(address caller);
    error UnknownMerchant(address merchant);
    error OverCap(uint256 amount, uint256 cap);

    event Paid(address indexed merchant, uint256 amount, bytes32 indexed orderId, bool large);

    constructor(address treasury, uint256 cap, address[] memory listed) {
        account = treasury;
        perPaymentCap = cap;
        for (uint256 i = 0; i < listed.length; i++) {
            merchants[listed[i]] = true;
        }
    }

    function pay(address merchant, uint256 amount, bytes32 orderId) external {
        _authorize(merchant);
        if (amount > perPaymentCap) revert OverCap(amount, perPaymentCap);
        _record(merchant, amount, orderId, false);
    }

    function payLarge(address merchant, uint256 amount, bytes32 orderId) external {
        _authorize(merchant);
        _record(merchant, amount, orderId, true);
    }

    function _authorize(address merchant) private view {
        if (msg.sender != account) revert NotAccount(msg.sender);
        if (!merchants[merchant]) revert UnknownMerchant(merchant);
    }

    function _record(address merchant, uint256 amount, bytes32 orderId, bool large) private {
        paidTo[merchant] += amount;
        emit Paid(merchant, amount, orderId, large);
    }
}
