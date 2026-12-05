// Investigation B (Plan.md): B1-B4 on a local Anvil chain only.
// Usage: node demo/bloxchain/investigate-b.mjs [port]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ALL_ERROR_ABI,
  BasicFactory,
  createBitmapFromActions,
  EngineBlox,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  explainError,
  GAS_ENVELOPE,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GUARD_CONTROLLER_OPERATION_TYPES as GC_OP,
  GuardConfigActionType,
  GuardController,
  guardConfigBatchExecutionParams,
  MetaTransactionSigner,
  metaTxDeadlineFor,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RBAC,
  RUNTIME_RBAC_OPERATION_TYPES as RBAC_OP,
  RoleConfigActionType,
  RuntimeRBAC,
  readInnerOutcomes,
  roleConfigBatchExecutionParams,
  TxAction,
  TxStatus,
  txIdFromReceipt,
} from '@bloxchain/sdk';
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  parseEther,
  parseEventLogs,
  recoverAddress,
  toFunctionSelector,
  toHex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  artifact,
  deploy,
  fundedFixture,
  mined,
  upstreamFixture,
} from './governed.mjs';

const PAY = 'pay(address,uint256,bytes32)';
const PAY_LARGE = 'payLarge(address,uint256,bytes32)';
const pay = toFunctionSelector(PAY);
const payLarge = toFunctionSelector(PAY_LARGE);
const AGENT_ROLE_NAME = 'AGENT_ROLE';
const agentRole = keccak256(toHex(AGENT_ROLE_NAME));
const PAYMENT_OPERATION = 'BUDGET_PAYMENT';
const paymentOperation = keccak256(toHex(PAYMENT_OPERATION));
const ONE_DAY = 86_400n;
const CAP = 100n;
const CALL_GAS = 200_000n;
const SEND_GAS = 1_500_000n;
const GUARD_BATCH_GAS = 3_000_000n;
const BATCH_OVERHEAD_GAS = 500_000n;

const probeCode = JSON.parse(
  readFileSync(
    new URL(
      '../../contracts/out/PaymentProbe.sol/PaymentProbe.json',
      import.meta.url
    ),
    'utf8'
  )
);
const errorAbi = [
  ...ALL_ERROR_ABI,
  ...probeCode.abi.filter(({ type }) => type === 'error'),
];
const bitmap = (...actions) => createBitmapFromActions(actions);
const order = (label) => keccak256(toHex(label));
const payArgs = (merchant, amount, label) =>
  encodeAbiParameters(parseAbiParameters('address, uint256, bytes32'), [
    merchant,
    amount,
    order(label),
  ]);

function innerOutcome(receipt, account) {
  const outcomes = readInnerOutcomes(receipt, {
    address: account,
    abi: errorAbi,
  });
  assert.equal(outcomes.length, 1, 'Expected exactly one inner record');
  const [outcome] = outcomes;
  return {
    txId: outcome.txId,
    status: outcome.statusName,
    error: outcome.failure?.errorName,
  };
}

/** An outer revert: name it from eth_call, then prove it on chain with a mined reverted tx. */
async function onChainRevert(client, wallet, call) {
  const request = { ...call, abi: [...call.abi, ...errorAbi], gas: SEND_GAS };
  let explained;
  try {
    await client.simulateContract({ ...request, account: wallet.account });
  } catch (error) {
    explained = explainError(error, { abi: errorAbi });
  }
  assert.ok(explained, `${call.functionName} unexpectedly succeeded`);
  assert.equal(explained.kind, 'revert', explained.message);
  const hash = await wallet.writeContract(request);
  const receipt = await client.waitForTransactionReceipt({
    hash,
    timeout: 30_000,
  });
  assert.equal(receipt.status, 'reverted');
  return { error: explained.errorName, args: explained.args, tx: hash };
}

function metaSigner(ctx, key) {
  const reader = new GuardController(
    ctx.client,
    undefined,
    ctx.account,
    ctx.chain
  );
  const builder = new MetaTransactionSigner(
    ctx.client,
    undefined,
    ctx.account,
    ctx.chain
  );
  const params = async (handler, action) =>
    reader.createMetaTxParams(
      ctx.account,
      handler,
      action,
      await metaTxDeadlineFor(ctx.client, 600),
      0n,
      key.address
    );
  const signed = async (unsigned) => {
    const signature = await key.sign({ hash: unsigned.message });
    const recovered = await recoverAddress({
      hash: unsigned.message,
      signature,
    });
    assert.equal(recovered.toLowerCase(), key.address.toLowerCase());
    return { ...unsigned, signature };
  };
  return {
    address: key.address,
    async forNew({
      handler,
      action,
      target,
      selector,
      params: data,
      gas,
      operation,
    }) {
      return signed(
        await builder.createUnsignedMetaTransactionForNew(
          {
            requester: key.address,
            target,
            value: 0n,
            gasLimit: gas,
            operationType: operation,
            executionSelector: selector,
            executionParams: data,
          },
          await params(handler, action)
        )
      );
    },
    async forExisting(txId, handler, action) {
      return signed(
        await builder.createUnsignedMetaTransactionForExisting(
          txId,
          await params(handler, action)
        )
      );
    },
  };
}

async function ownerBatch(ctx, kind, actions) {
  const { client, addresses, owner, guard, roles, relay } = ctx;
  const guardKind = kind === 'guard';
  const definition = guardKind
    ? addresses.GuardControllerDefinitions
    : addresses.RuntimeRBACDefinitions;
  // With GAS_ENVELOPE.guardConfigBatch (1,000,000) as both limits, this batch (two
  // REGISTER_FUNCTION, two whitelist adds) reverted once at 970,903 gas used; out of gas inferred.
  const gas = guardKind ? GUARD_BATCH_GAS : GAS_ENVELOPE.roleConfigBatch;
  const meta = await owner.forNew({
    handler: guardKind
      ? GC.GUARD_CONFIG_BATCH_META_SELECTOR
      : RBAC.ROLE_CONFIG_BATCH_META_SELECTOR,
    action: TxAction.SIGN_META_REQUEST_AND_APPROVE,
    target: ctx.account,
    selector: guardKind
      ? GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR
      : RBAC.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
    operation: guardKind
      ? GC_OP.CONTROLLER_CONFIG_BATCH
      : RBAC_OP.ROLE_CONFIG_BATCH,
    params: guardKind
      ? guardConfigBatchExecutionParams(client, definition, actions)
      : roleConfigBatchExecutionParams(client, definition, actions),
    gas,
  });
  const options = {
    from: relay.account.address,
    gas: gas + BATCH_OVERHEAD_GAS,
  };
  const tx = guardKind
    ? await guard.guardConfigBatchRequestAndApprove(meta, options)
    : await roles.roleConfigBatchRequestAndApprove(meta, options);
  const receipt = await mined(client, tx.hash);
  return { receipt, outcome: innerOutcome(receipt, ctx.account) };
}

function grant(ctx, role, selector, actions, handlers) {
  return {
    actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
    data: encodeAddFunctionToRole(
      ctx.client,
      ctx.addresses.RuntimeRBACDefinitions,
      role,
      {
        functionSelector: selector,
        grantedActionsBitmap: bitmap(...actions),
        handlerForSelectors: handlers,
      }
    ),
  };
}

async function setup(port) {
  const { chain, transport } = fundedFixture(port);
  const client = createPublicClient({ chain, transport: transport() });
  // Refuse anything but a local Anvil before any anvil_* or evm_* call.
  assert.match(
    await client.request({ method: 'web3_clientVersion' }),
    /anvil/i
  );
  assert.equal(await client.getChainId(), 31337);
  const keys = Object.fromEntries(
    [
      'owner',
      'relay',
      'agent',
      'approver',
      'recovery',
      'merchant',
      'stranger',
    ].map((name) => [name, privateKeyToAccount(generatePrivateKey())])
  );
  for (const name of ['owner', 'relay']) {
    await client.request({
      method: 'anvil_setBalance',
      params: [keys[name].address, `0x${parseEther('2').toString(16)}`],
    });
  }
  const wallet = (key) =>
    createWalletClient({ chain, account: key, transport: transport() });
  const ownerWallet = wallet(keys.owner);
  const relayWallet = wallet(keys.relay);
  const agentWallet = wallet(keys.agent);
  const addresses = await upstreamFixture(client, ownerWallet);
  const factory = new BasicFactory(
    client,
    ownerWallet,
    addresses.factory,
    chain
  );
  const clone = await factory.cloneBlox(
    {
      initialOwner: keys.owner.address,
      broadcaster: keys.relay.address,
      recovery: keys.recovery.address,
      timeLockPeriodSec: ONE_DAY,
    },
    { from: keys.owner.address }
  );
  const minted = await mined(client, clone.hash);
  const [event] = parseEventLogs({
    abi: artifact('BasicFactory').abi,
    eventName: 'BloxCloned',
    logs: minted.logs,
  });
  const account = event?.args.clone;
  assert.ok(account, 'Factory mint did not emit a clone');
  const probe = await deploy(
    client,
    ownerWallet,
    probeCode.abi,
    probeCode.bytecode.object,
    [account, CAP, [keys.merchant.address]]
  );
  const unlistedProbe = await deploy(
    client,
    ownerWallet,
    probeCode.abi,
    probeCode.bytecode.object,
    [account, CAP, [keys.merchant.address]]
  );
  const ctx = {
    client,
    chain,
    addresses,
    account,
    probe,
    unlistedProbe,
    keys,
    relay: relayWallet,
    ownerWallet,
    agentWallet,
    guard: new GuardController(client, relayWallet, account, chain),
    roles: new RuntimeRBAC(client, relayWallet, account, chain),
    reader: new GuardController(
      client,
      undefined,
      account,
      chain,
      keys.owner.address
    ),
  };
  ctx.owner = metaSigner(ctx, keys.owner);
  ctx.agent = metaSigner(ctx, keys.agent);
  ctx.approver = metaSigner(ctx, keys.approver);
  assert.equal(await ctx.reader.getTimeLockPeriodSec(), ONE_DAY);
  return ctx;
}

const paidTo = (ctx, merchant) =>
  ctx.client.readContract({
    address: ctx.probe,
    abi: probeCode.abi,
    functionName: 'paidTo',
    args: [merchant],
  });

/** B1: a custom AGENT_ROLE and the agent key, via CREATE_ROLE and ADD_WALLET. */
async function b1(ctx) {
  const definition = ctx.addresses.RuntimeRBACDefinitions;
  const { receipt, outcome } = await ownerBatch(ctx, 'roles', [
    {
      actionType: RoleConfigActionType.CREATE_ROLE,
      data: encodeCreateRole(ctx.client, definition, AGENT_ROLE_NAME, 1n),
    },
    {
      actionType: RoleConfigActionType.ADD_WALLET,
      data: encodeAddWallet(
        ctx.client,
        definition,
        agentRole,
        ctx.keys.agent.address
      ),
    },
  ]);
  assert.equal(outcome.status, 'COMPLETED');
  // getRole returns the Solidity tuple (roleName, roleHash, maxWallets, walletCount, isProtected).
  const [roleName, , maxWallets, walletCount, isProtected] =
    await ctx.reader.getRole(agentRole);
  const role = { roleName, maxWallets, walletCount, isProtected };
  assert.equal(role.roleName, AGENT_ROLE_NAME);
  assert.equal(role.walletCount, 1n);
  assert.equal(role.isProtected, false);
  assert.equal(role.maxWallets, 1n);
  assert.equal(
    await ctx.reader.hasRole(agentRole, ctx.keys.agent.address),
    true
  );
  assert.deepEqual(
    (await ctx.reader.getWalletRoles(ctx.keys.agent.address)).map((r) =>
      r.toLowerCase()
    ),
    [agentRole.toLowerCase()]
  );
  return {
    verified: 'anvil',
    result: 'possible',
    tx: receipt.transactionHash,
    role: {
      name: role.roleName,
      hash: agentRole,
      maxWallets: Number(role.maxWallets),
      walletCount: Number(role.walletCount),
      isProtected: role.isProtected,
    },
    agentRoles: [AGENT_ROLE_NAME],
  };
}

async function registerPaymentFunctions(ctx) {
  const definition = ctx.addresses.GuardControllerDefinitions;
  const { receipt, outcome } = await ownerBatch(ctx, 'guard', [
    {
      actionType: GuardConfigActionType.REGISTER_FUNCTION,
      data: encodeRegisterFunction(
        ctx.client,
        definition,
        PAY,
        PAYMENT_OPERATION,
        [
          TxAction.SIGN_META_REQUEST_AND_APPROVE,
          TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
        ]
      ),
    },
    {
      actionType: GuardConfigActionType.REGISTER_FUNCTION,
      // No request-and-approve action: a large payment can only enter as a held request.
      data: encodeRegisterFunction(
        ctx.client,
        definition,
        PAY_LARGE,
        PAYMENT_OPERATION,
        [
          TxAction.EXECUTE_TIME_DELAY_REQUEST,
          TxAction.EXECUTE_TIME_DELAY_APPROVE,
          TxAction.EXECUTE_TIME_DELAY_CANCEL,
          TxAction.SIGN_META_APPROVE,
          TxAction.SIGN_META_CANCEL,
          TxAction.EXECUTE_META_APPROVE,
          TxAction.EXECUTE_META_CANCEL,
        ]
      ),
    },
    ...[pay, payLarge].map((selector) => ({
      actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
      data: encodeAddTargetToWhitelist(
        ctx.client,
        definition,
        selector,
        ctx.probe
      ),
    })),
  ]);
  assert.equal(outcome.status, 'COMPLETED');
  return receipt.transactionHash;
}

/** B2: SIGN_META_REQUEST_AND_APPROVE on the payment function for AGENT_ROLE. */
async function b2(ctx) {
  const registered = await registerPaymentFunctions(ctx);
  const { receipt, outcome } = await ownerBatch(ctx, 'roles', [
    grant(
      ctx,
      agentRole,
      GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
      [TxAction.SIGN_META_REQUEST_AND_APPROVE],
      [GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR]
    ),
    grant(ctx, agentRole, pay, [TxAction.SIGN_META_REQUEST_AND_APPROVE], [pay]),
    grant(
      ctx,
      EngineBlox.BROADCASTER_ROLE,
      pay,
      [TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
      [pay]
    ),
  ]);
  assert.equal(outcome.status, 'COMPLETED');

  const agentPays = async (target, merchant, amount, label) => {
    const meta = await ctx.agent.forNew({
      handler: GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
      action: TxAction.SIGN_META_REQUEST_AND_APPROVE,
      target,
      selector: pay,
      params: payArgs(merchant, amount, label),
      gas: CALL_GAS,
      operation: paymentOperation,
    });
    return meta;
  };
  const relayed = async (meta) => {
    const tx = await ctx.guard.requestAndApproveExecution(meta, {
      from: ctx.keys.relay.address,
      gas: SEND_GAS,
    });
    const mintedReceipt = await mined(ctx.client, tx.hash);
    return { tx: tx.hash, ...innerOutcome(mintedReceipt, ctx.account) };
  };
  const merchant = ctx.keys.merchant.address;

  const allowed = await relayed(
    await agentPays(ctx.probe, merchant, 40n, 'b2-allowed')
  );
  assert.equal(allowed.status, 'COMPLETED');
  assert.equal(await paidTo(ctx, merchant), 40n);

  const overCap = await relayed(
    await agentPays(ctx.probe, merchant, CAP + 50n, 'b2-over-cap')
  );
  assert.equal(overCap.status, 'FAILED');
  assert.equal(overCap.error, 'OverCap');
  const unknownMerchant = await relayed(
    await agentPays(ctx.probe, ctx.keys.stranger.address, 10n, 'b2-unknown')
  );
  assert.equal(unknownMerchant.status, 'FAILED');
  assert.equal(unknownMerchant.error, 'UnknownMerchant');
  assert.equal(await paidTo(ctx, merchant), 40n);

  const unlistedTarget = await onChainRevert(ctx.client, ctx.relay, {
    address: ctx.account,
    abi: ctx.guard.abi,
    functionName: 'requestAndApproveExecution',
    args: [await agentPays(ctx.unlistedProbe, merchant, 10n, 'b2-unlisted')],
  });
  assert.equal(unlistedTarget.error, 'TargetNotWhitelisted');

  // The hold must not be skippable: payLarge's schema has no request-and-approve action.
  const largeOneStep = await onChainRevert(ctx.client, ctx.relay, {
    address: ctx.account,
    abi: ctx.guard.abi,
    functionName: 'requestAndApproveExecution',
    args: [
      await ctx.agent.forNew({
        handler: GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
        action: TxAction.SIGN_META_REQUEST_AND_APPROVE,
        target: ctx.probe,
        selector: payLarge,
        params: payArgs(merchant, 500n, 'b2-large-one-step'),
        gas: CALL_GAS,
        operation: paymentOperation,
      }),
    ],
  });
  assert.equal(largeOneStep.error, 'NoPermission');
  assert.equal(
    String(largeOneStep.args.caller).toLowerCase(),
    ctx.keys.relay.address.toLowerCase()
  );
  const largeGrant = await ownerBatch(ctx, 'roles', [
    grant(
      ctx,
      agentRole,
      payLarge,
      [TxAction.SIGN_META_REQUEST_AND_APPROVE],
      [payLarge]
    ),
  ]);
  assert.equal(largeGrant.outcome.status, 'FAILED');
  assert.equal(largeGrant.outcome.error, 'NotSupported');

  assert.equal(
    await ctx.client.getTransactionCount({ address: ctx.keys.agent.address }),
    0
  );
  return {
    verified: 'anvil',
    result: 'possible',
    setup: {
      registerAndWhitelist: registered,
      grants: receipt.transactionHash,
    },
    grantsNeeded: [
      'AGENT_ROLE: requestAndApproveExecution (handler) SIGN_META_REQUEST_AND_APPROVE',
      'AGENT_ROLE: pay SIGN_META_REQUEST_AND_APPROVE',
      'BROADCASTER_ROLE: pay EXECUTE_META_REQUEST_AND_APPROVE',
    ],
    agentSentTransactions: 0,
    allowed,
    overCap,
    unknownMerchant,
    unlistedTarget,
    largeOneStep,
    grantSignMetaRequestAndApproveOnPayLarge: {
      tx: largeGrant.receipt.transactionHash,
      status: largeGrant.outcome.status,
      error: largeGrant.outcome.error,
    },
  };
}

/** B3: hold with executeWithTimeLock, then owner-signed approve and cancel. */
async function b3(ctx) {
  const { receipt, outcome } = await ownerBatch(ctx, 'roles', [
    grant(
      ctx,
      agentRole,
      GC.EXECUTE_WITH_TIMELOCK_SELECTOR,
      [TxAction.EXECUTE_TIME_DELAY_REQUEST],
      [GC.EXECUTE_WITH_TIMELOCK_SELECTOR]
    ),
    grant(
      ctx,
      agentRole,
      payLarge,
      [TxAction.EXECUTE_TIME_DELAY_REQUEST],
      [payLarge]
    ),
    grant(
      ctx,
      EngineBlox.OWNER_ROLE,
      payLarge,
      [
        TxAction.EXECUTE_TIME_DELAY_APPROVE,
        TxAction.EXECUTE_TIME_DELAY_CANCEL,
        TxAction.SIGN_META_APPROVE,
        TxAction.SIGN_META_CANCEL,
      ],
      [payLarge]
    ),
    grant(
      ctx,
      EngineBlox.BROADCASTER_ROLE,
      payLarge,
      [
        TxAction.EXECUTE_TIME_DELAY_REQUEST,
        TxAction.EXECUTE_META_APPROVE,
        TxAction.EXECUTE_META_CANCEL,
      ],
      [payLarge]
    ),
    grant(
      ctx,
      EngineBlox.BROADCASTER_ROLE,
      GC.EXECUTE_WITH_TIMELOCK_SELECTOR,
      [TxAction.EXECUTE_TIME_DELAY_REQUEST],
      [GC.EXECUTE_WITH_TIMELOCK_SELECTOR]
    ),
  ]);
  assert.equal(outcome.status, 'COMPLETED');
  // executeWithTimeLock has no signed form: the agent key sends it and pays gas.
  await ctx.client.request({
    method: 'anvil_setBalance',
    params: [ctx.keys.agent.address, `0x${parseEther('1').toString(16)}`],
  });
  const agentGuard = new GuardController(
    ctx.client,
    ctx.agentWallet,
    ctx.account,
    ctx.chain
  );
  const merchant = ctx.keys.merchant.address;
  const hold = async (
    label,
    requester = ctx.keys.agent,
    controller = agentGuard
  ) => {
    const tx = await controller.executeWithTimeLock(
      ctx.probe,
      0n,
      payLarge,
      payArgs(merchant, 500n, label),
      CALL_GAS,
      paymentOperation,
      { from: requester.address, gas: SEND_GAS }
    );
    const heldReceipt = await mined(ctx.client, tx.hash);
    const txId = txIdFromReceipt(heldReceipt, { address: ctx.account });
    const record = await ctx.reader.getTransaction(txId);
    const requested = await ctx.client.getBlock({
      blockNumber: heldReceipt.blockNumber,
    });
    assert.equal(Number(record.status), TxStatus.PENDING);
    assert.equal(record.releaseTime - requested.timestamp, ONE_DAY);
    assert.equal(
      record.params.requester.toLowerCase(),
      requester.address.toLowerCase()
    );
    return {
      txId,
      releaseTime: record.releaseTime,
      requester: requester.address,
      tx: tx.hash,
    };
  };
  const status = async (txId) =>
    Number((await ctx.reader.getTransaction(txId)).status);
  const relayedMeta = async (functionName, meta) => {
    const hash = await ctx.relay.writeContract({
      address: ctx.account,
      abi: ctx.guard.abi,
      functionName,
      args: [meta],
      gas: SEND_GAS,
    });
    const r = await mined(ctx.client, hash);
    const block = await ctx.client.getBlock({ blockNumber: r.blockNumber });
    return {
      tx: hash,
      blockTime: block.timestamp,
      ...innerOutcome(r, ctx.account),
    };
  };

  // Approve without waiting: direct approve is refused, the owner's signed approve runs.
  const first = await hold('b3-meta-approve');
  const directApproveEarly = await onChainRevert(ctx.client, ctx.ownerWallet, {
    address: ctx.account,
    abi: ctx.guard.abi,
    functionName: 'approveTimeLockExecution',
    args: [first.txId],
  });
  assert.equal(directApproveEarly.error, 'BeforeReleaseTime');
  const metaApprove = await relayedMeta(
    'approveTimeLockExecutionWithMetaTx',
    await ctx.owner.forExisting(
      first.txId,
      GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
      TxAction.SIGN_META_APPROVE
    )
  );
  assert.equal(metaApprove.status, 'COMPLETED');
  assert.ok(
    metaApprove.blockTime < first.releaseTime,
    'Approval must land before releaseTime'
  );
  assert.equal(await paidTo(ctx, merchant), 40n + 500n);

  // The agent cannot approve its own held request.
  const second = await hold('b3-self-approve-then-direct-cancel');
  const selfApprove = await onChainRevert(ctx.client, ctx.relay, {
    address: ctx.account,
    abi: ctx.guard.abi,
    functionName: 'approveTimeLockExecutionWithMetaTx',
    args: [
      await ctx.agent.forExisting(
        second.txId,
        GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
        TxAction.SIGN_META_APPROVE
      ),
    ],
  });
  assert.equal(selfApprove.error, 'SignerNotAuthorized');

  // Cancel at once, directly by the owner key.
  const cancelHash = await ctx.ownerWallet.writeContract({
    address: ctx.account,
    abi: ctx.guard.abi,
    functionName: 'cancelTimeLockExecution',
    args: [second.txId],
    gas: SEND_GAS,
  });
  const cancelReceipt = await mined(ctx.client, cancelHash);
  const cancelBlock = await ctx.client.getBlock({
    blockNumber: cancelReceipt.blockNumber,
  });
  assert.equal(await status(second.txId), TxStatus.CANCELLED);
  assert.ok(cancelBlock.timestamp < second.releaseTime);
  const directCancel = {
    tx: cancelHash,
    blockTime: cancelBlock.timestamp,
    ...innerOutcome(cancelReceipt, ctx.account),
  };

  // Cancel at once, by an owner signature relayed by the broadcaster.
  const third = await hold('b3-meta-cancel');
  const metaCancel = await relayedMeta(
    'cancelTimeLockExecutionWithMetaTx',
    await ctx.owner.forExisting(
      third.txId,
      GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR,
      TxAction.SIGN_META_CANCEL
    )
  );
  assert.equal(metaCancel.status, 'CANCELLED');
  assert.ok(metaCancel.blockTime < third.releaseTime);
  assert.equal(await paidTo(ctx, merchant), 40n + 500n);

  // The relay key can submit the same hold, so the agent key needs no gas on this path.
  const relayHeld = await hold('b3-relay-hold', ctx.keys.relay, ctx.guard);
  const relayHoldCancel = await relayedMeta(
    'cancelTimeLockExecutionWithMetaTx',
    await ctx.owner.forExisting(
      relayHeld.txId,
      GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR,
      TxAction.SIGN_META_CANCEL
    )
  );
  assert.equal(relayHoldCancel.status, 'CANCELLED');

  // A role with only approve and cancel signing rights can stand in for the owner key.
  const approverRoleName = 'APPROVER_ROLE';
  const approverRole = keccak256(toHex(approverRoleName));
  const rbacDefinition = ctx.addresses.RuntimeRBACDefinitions;
  const approverSetup = await ownerBatch(ctx, 'roles', [
    {
      actionType: RoleConfigActionType.CREATE_ROLE,
      data: encodeCreateRole(ctx.client, rbacDefinition, approverRoleName, 1n),
    },
    {
      actionType: RoleConfigActionType.ADD_WALLET,
      data: encodeAddWallet(
        ctx.client,
        rbacDefinition,
        approverRole,
        ctx.keys.approver.address
      ),
    },
    grant(
      ctx,
      approverRole,
      GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
      [TxAction.SIGN_META_APPROVE],
      [GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR]
    ),
    grant(
      ctx,
      approverRole,
      GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR,
      [TxAction.SIGN_META_CANCEL],
      [GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR]
    ),
    grant(
      ctx,
      approverRole,
      payLarge,
      [TxAction.SIGN_META_APPROVE, TxAction.SIGN_META_CANCEL],
      [payLarge]
    ),
  ]);
  assert.equal(approverSetup.outcome.status, 'COMPLETED');
  const approverHeld = await hold('b3-approver-approve');
  const approverApprove = await relayedMeta(
    'approveTimeLockExecutionWithMetaTx',
    await ctx.approver.forExisting(
      approverHeld.txId,
      GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
      TxAction.SIGN_META_APPROVE
    )
  );
  assert.equal(approverApprove.status, 'COMPLETED');
  assert.ok(approverApprove.blockTime < approverHeld.releaseTime);
  assert.equal(await paidTo(ctx, merchant), 40n + 1000n);
  const approverCancelHeld = await hold('b3-approver-cancel');
  const approverCancel = await relayedMeta(
    'cancelTimeLockExecutionWithMetaTx',
    await ctx.approver.forExisting(
      approverCancelHeld.txId,
      GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR,
      TxAction.SIGN_META_CANCEL
    )
  );
  assert.equal(approverCancel.status, 'CANCELLED');
  // The approver key cannot change the account's rules.
  const guardDefinition = ctx.addresses.GuardControllerDefinitions;
  const approverConfig = await onChainRevert(ctx.client, ctx.relay, {
    address: ctx.account,
    abi: ctx.guard.abi,
    functionName: 'guardConfigBatchRequestAndApprove',
    args: [
      await ctx.approver.forNew({
        handler: GC.GUARD_CONFIG_BATCH_META_SELECTOR,
        action: TxAction.SIGN_META_REQUEST_AND_APPROVE,
        target: ctx.account,
        selector: GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
        operation: GC_OP.CONTROLLER_CONFIG_BATCH,
        params: guardConfigBatchExecutionParams(ctx.client, guardDefinition, [
          {
            actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
            data: encodeAddTargetToWhitelist(
              ctx.client,
              guardDefinition,
              pay,
              ctx.unlistedProbe
            ),
          },
        ]),
        gas: GUARD_BATCH_GAS,
      }),
    ],
  });
  assert.equal(approverConfig.error, 'SignerNotAuthorized');

  // Last, and only here, move chain time forward to show the direct path after the hold.
  const fourth = await hold('b3-direct-approve-after-evm-increaseTime');
  await ctx.client.request({
    method: 'evm_increaseTime',
    params: [Number(ONE_DAY) + 1],
  });
  await ctx.client.request({ method: 'evm_mine', params: [] });
  const approveHash = await ctx.ownerWallet.writeContract({
    address: ctx.account,
    abi: ctx.guard.abi,
    functionName: 'approveTimeLockExecution',
    args: [fourth.txId],
    gas: SEND_GAS,
  });
  const approveReceipt = await mined(ctx.client, approveHash);
  const directAfterIncrease = {
    tx: approveHash,
    timeAdvancedBy: 'evm_increaseTime',
    ...innerOutcome(approveReceipt, ctx.account),
  };
  assert.equal(directAfterIncrease.status, 'COMPLETED');
  assert.equal(await paidTo(ctx, merchant), 40n + 1500n);

  return {
    verified: 'anvil',
    result: 'possible',
    grants: receipt.transactionHash,
    timeLockPeriodSec: Number(ONE_DAY),
    agentNeedsGas: true,
    held: [
      first,
      second,
      third,
      relayHeld,
      approverHeld,
      approverCancelHeld,
      fourth,
    ].map(({ txId, requester, tx }) => ({ txId, requester, tx })),
    withoutTimeTravel: {
      directApproveEarly,
      metaApprove: { ...metaApprove, releaseTime: first.releaseTime },
      selfApprove,
      directCancel: { ...directCancel, releaseTime: second.releaseTime },
      metaCancel: { ...metaCancel, releaseTime: third.releaseTime },
      relayHoldCancel,
      approverRole: {
        setup: approverSetup.receipt.transactionHash,
        approve: { ...approverApprove, releaseTime: approverHeld.releaseTime },
        cancel: approverCancel,
        changeRules: approverConfig,
      },
    },
    withEvmIncreaseTime: { directAfterIncrease },
  };
}

/** B4: limits in the payment contract or in Bloxchain hooks. */
async function b4(ctx, b2Result) {
  const accountAbi = artifact('BasicAccount').abi;
  const names = new Set(
    accountAbi.filter(({ type }) => type === 'function').map(({ name }) => name)
  );
  const hooksPay = await ctx.reader.getHooks(pay);
  const hooksPayLarge = await ctx.reader.getHooks(payLarge);
  assert.deepEqual(hooksPay, []);
  assert.deepEqual(hooksPayLarge, []);
  const maxHooks = await ctx.client.readContract({
    address: ctx.addresses.EngineBlox,
    abi: artifact('EngineBlox').abi,
    functionName: 'MAX_HOOKS_PER_SELECTOR',
  });
  const setHook = await onChainRevert(ctx.client, ctx.ownerWallet, {
    address: ctx.account,
    abi: [
      {
        type: 'function',
        name: 'setHook',
        stateMutability: 'nonpayable',
        inputs: [
          { name: 'functionSelector', type: 'bytes4' },
          { name: 'hook', type: 'address' },
        ],
        outputs: [],
      },
    ],
    functionName: 'setHook',
    args: [pay, ctx.probe],
  });
  assert.equal(setHook.error, 'NotSupported');
  assert.equal(names.has('getHooks'), true);
  assert.equal(names.has('setHook'), false);
  assert.equal(names.has('clearHook'), false);
  return {
    verified: 'anvil',
    result: 'contract',
    basicAccountAbi: { getHooks: true, setHook: false, clearHook: false },
    getHooks: { pay: hooksPay, payLarge: hooksPayLarge },
    maxHooksPerSelector: Number(maxHooks),
    setHookCall: setHook,
    guardConfigActionTypes: Object.keys(GuardConfigActionType).filter((k) =>
      Number.isNaN(Number(k))
    ),
    contractCap: {
      overCap: b2Result.overCap,
      unknownMerchant: b2Result.unknownMerchant,
    },
  };
}

export async function investigateB({ port = 8545 } = {}) {
  const ctx = await setup(port);
  const B1 = await b1(ctx);
  const B2 = await b2(ctx);
  const B3 = await b3(ctx);
  const B4 = await b4(ctx, B2);
  return {
    chainId: await ctx.client.getChainId(),
    account: ctx.account,
    probe: ctx.probe,
    unlistedProbe: ctx.unlistedProbe,
    roles: {
      owner: ctx.keys.owner.address,
      relay: ctx.keys.relay.address,
      agent: ctx.keys.agent.address,
      merchant: ctx.keys.merchant.address,
      stranger: ctx.keys.stranger.address,
    },
    selectors: { pay, payLarge },
    B1,
    B2,
    B3,
    B4,
  };
}

try {
  const result = await investigateB({ port: Number(process.argv[2] ?? 8545) });
  process.stdout.write(
    `${JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
