// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice The rules for an agent's budget. Only the governed account can call it.
/// @dev `pay` checks the merchant list, the per-payment cap and the per-period cap, so the account
///      lets the agent sign it alone. `payLarge` checks the merchant list only. The account registers
///      it without request-and-approve, so it settles only through a held request that the owner or
///      an approver approves. Funds stay in the account: this contract pulls them with the account's
///      ERC-20 allowance. The rules are fixed at deployment. Changing them means deploying a new
///      Budget and whitelisting it on the account, which only the owner can do.
contract Budget {
    address public immutable account;
    address public immutable token;
    uint256 public immutable perPaymentCap;
    uint256 public immutable periodCap;
    uint256 public immutable periodLength;
    uint256 public immutable startTime;
    mapping(address => bool) public merchants;
    mapping(bytes32 => bool) public settled;
    uint256 public spentPeriodStart;
    uint256 public spentInPeriod;

    error InvalidRules();
    error NotAccount(address caller);
    error UnknownMerchant(address merchant);
    error ZeroAmount();
    error OverCap(uint256 amount, uint256 cap);
    error OverPeriodCap(uint256 spent, uint256 amount, uint256 cap);
    error OrderAlreadySettled(bytes32 orderId);
    error TransferFailed();

    event Paid(address indexed merchant, uint256 amount, bytes32 indexed orderId, bool large);

    constructor(
        address treasury,
        address asset,
        uint256 paymentCap,
        uint256 capPerPeriod,
        uint256 period,
        address[] memory listed
    ) {
        if (
            treasury == address(0) || asset.code.length == 0 || paymentCap == 0 || capPerPeriod < paymentCap
                || period == 0
        ) {
            revert InvalidRules();
        }
        account = treasury;
        token = asset;
        perPaymentCap = paymentCap;
        periodCap = capPerPeriod;
        periodLength = period;
        startTime = block.timestamp;
        spentPeriodStart = block.timestamp;
        for (uint256 i = 0; i < listed.length; i++) {
            if (listed[i] == address(0)) revert InvalidRules();
            merchants[listed[i]] = true;
        }
    }

    /// @notice A payment the agent may make alone: listed merchant, under both caps, new order.
    function pay(address merchant, uint256 amount, bytes32 orderId) external {
        _authorize(merchant, amount, orderId);
        if (amount > perPaymentCap) revert OverCap(amount, perPaymentCap);
        uint256 spent = spentThisPeriod();
        if (spent + amount > periodCap) revert OverPeriodCap(spent, amount, periodCap);
        spentPeriodStart = currentPeriodStart();
        spentInPeriod = spent + amount;
        _settle(merchant, amount, orderId, false);
    }

    /// @notice A payment above the caps. Reached only through a held request that someone approved,
    ///         so it does not count against the agent's period cap.
    function payLarge(address merchant, uint256 amount, bytes32 orderId) external {
        _authorize(merchant, amount, orderId);
        _settle(merchant, amount, orderId, true);
    }

    function currentPeriodStart() public view returns (uint256) {
        return startTime + ((block.timestamp - startTime) / periodLength) * periodLength;
    }

    function spentThisPeriod() public view returns (uint256) {
        return spentPeriodStart == currentPeriodStart() ? spentInPeriod : 0;
    }

    /// @notice What the agent can still pay alone in this period.
    function remainingThisPeriod() external view returns (uint256) {
        return periodCap - spentThisPeriod();
    }

    function _authorize(address merchant, uint256 amount, bytes32 orderId) private view {
        if (msg.sender != account) revert NotAccount(msg.sender);
        if (!merchants[merchant]) revert UnknownMerchant(merchant);
        if (amount == 0) revert ZeroAmount();
        if (settled[orderId]) revert OrderAlreadySettled(orderId);
    }

    function _settle(address merchant, uint256 amount, bytes32 orderId, bool large) private {
        settled[orderId] = true;
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSignature("transferFrom(address,address,uint256)", account, merchant, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert TransferFailed();
        emit Paid(merchant, amount, orderId, large);
    }
}
