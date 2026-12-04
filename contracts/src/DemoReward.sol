// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Non-redeemable, single-delivery test credits. Not a general ERC-20.
contract DemoReward {
    address public immutable account;
    address public immutable worker;
    uint256 public immutable quote;
    bytes32 public immutable acceptedArtifactHash;
    mapping(address => uint256) public balanceOf;

    error InvalidReward();
    event Transfer(address indexed from, address indexed to, uint256 value);

    constructor(address treasury, address provider, uint256 price, bytes32 artifactHash) {
        if (
            treasury == address(0) || provider == address(0) || treasury == provider || price == 0
                || artifactHash == bytes32(0)
        ) {
            revert InvalidReward();
        }
        account = treasury;
        worker = provider;
        quote = price;
        acceptedArtifactHash = artifactHash;
        balanceOf[treasury] = price;
        emit Transfer(address(0), treasury, price);
    }

    /// @dev Uses the protocol's built-in transfer selector, but permits exactly one job payout.
    function transfer(address to, uint256 amount) external returns (bool) {
        if (msg.sender != account || to != worker || amount != quote || balanceOf[account] != quote) {
            revert InvalidReward();
        }
        balanceOf[account] = 0;
        balanceOf[worker] = amount;
        emit Transfer(account, worker, amount);
        return true;
    }
}
