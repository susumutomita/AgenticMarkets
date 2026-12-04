// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Minimal escrow for a local-chain demonstration. No mainnet deployment.
contract VerifiedEscrow {
    enum State {
        Missing,
        Funded,
        Delivered,
        Paid,
        Refunded
    }

    struct Job {
        address buyer;
        address worker;
        uint64 expiresAt;
        State state;
        uint256 amount;
        bytes32 orderHash;
        bytes32 artifactHash;
    }

    address public immutable verifier;
    uint256 public lastJob;
    mapping(uint256 => Job) public jobs;
    mapping(address => uint256) public credit;

    error InvalidOrder();
    error BudgetExceeded();
    error WrongActor();
    error WrongState();
    error WrongArtifact();
    error WrongTime();
    error TransferFailed();

    event Funded(uint256 indexed id, address indexed buyer, address indexed worker, uint256 amount, bytes32 orderHash);
    event Delivered(uint256 indexed id, bytes32 artifactHash);
    event Settled(uint256 indexed id, bool accepted, bool expired);
    event Withdrawn(address indexed payee, uint256 amount);

    constructor(address independentVerifier) {
        if (independentVerifier == address(0)) revert InvalidOrder();
        verifier = independentVerifier;
    }

    function open(address worker, uint256 budget, uint64 expiresAt, bytes32 orderHash)
        external
        payable
        returns (uint256 id)
    {
        if (msg.value > budget) revert BudgetExceeded();
        if (
            msg.value == 0 || worker == address(0) || worker == msg.sender || worker == verifier
                || msg.sender == verifier || orderHash == bytes32(0)
        ) revert InvalidOrder();
        if (expiresAt <= block.timestamp) revert WrongTime();
        id = ++lastJob;
        jobs[id] = Job(msg.sender, worker, expiresAt, State.Funded, msg.value, orderHash, bytes32(0));
        emit Funded(id, msg.sender, worker, msg.value, orderHash);
    }

    function deliver(uint256 id, bytes32 artifactHash) external {
        Job storage job = jobs[id];
        if (msg.sender != job.worker) revert WrongActor();
        if (job.state != State.Funded) revert WrongState();
        if (block.timestamp >= job.expiresAt) revert WrongTime();
        if (artifactHash == bytes32(0)) revert WrongArtifact();
        job.state = State.Delivered;
        job.artifactHash = artifactHash;
        emit Delivered(id, artifactHash);
    }

    function verdict(uint256 id, bytes32 artifactHash, bool accepted) external {
        if (msg.sender != verifier) revert WrongActor();
        Job storage job = jobs[id];
        if (job.state != State.Delivered) revert WrongState();
        if (block.timestamp >= job.expiresAt) revert WrongTime();
        if (job.artifactHash != artifactHash) revert WrongArtifact();
        job.state = accepted ? State.Paid : State.Refunded;
        credit[accepted ? job.worker : job.buyer] += job.amount;
        emit Settled(id, accepted, false);
    }

    function refundExpired(uint256 id) external {
        Job storage job = jobs[id];
        if (msg.sender != job.buyer) revert WrongActor();
        if (job.state != State.Funded && job.state != State.Delivered) revert WrongState();
        if (block.timestamp < job.expiresAt) revert WrongTime();
        job.state = State.Refunded;
        credit[job.buyer] += job.amount;
        emit Settled(id, false, true);
    }

    function withdraw() external {
        uint256 amount = credit[msg.sender];
        if (amount == 0) revert WrongState();
        credit[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(msg.sender, amount);
    }
}
