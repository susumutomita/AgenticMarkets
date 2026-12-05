// The three outcomes of the budget account (Plan.md), end to end on a local Anvil chain only.
// Usage: node demo/bloxchain/run-budget-local.mjs [port]
// Needs `forge build` in contracts/ and `anvil --host 127.0.0.1 --chain-id 31337 --hardfork osaka`.
import assert from 'node:assert/strict';
import {
  BasicFactory,
  encodeAddTargetToWhitelist,
  GuardConfigActionType,
} from '@bloxchain/sdk';
import {
  createPublicClient,
  createWalletClient,
  parseEther,
  parseEventLogs,
  parseUnits,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { configBatchMeta, onChainRevert } from './account-kit.mjs';
import {
  agentPay,
  agentPaymentMeta,
  budgetCode,
  budgetContext,
  configureBudgetAccount,
  orderIdFrom,
  readBudget,
  readHold,
  relayHoldDecision,
  requestHold,
  selectors,
  signHoldDecision,
  tokenCode,
} from './budget.mjs';
import {
  artifact,
  deploy,
  fundedFixture,
  mined,
  upstreamFixture,
} from './governed.mjs';

const ONE_DAY = 86_400n;
const usd = (value) => parseUnits(value, 6);
const SUPPLY = usd('1000');
const CAP = usd('100');
const PERIOD_CAP = usd('150');

async function localChain(port) {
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
  const fund = (address, ether) =>
    client.request({
      method: 'anvil_setBalance',
      params: [address, `0x${parseEther(ether).toString(16)}`],
    });
  await fund(keys.owner.address, '2');
  await fund(keys.relay.address, '2');
  const wallet = (key) =>
    createWalletClient({ chain, account: key, transport: transport() });
  return { chain, client, keys, fund, wallet };
}

async function deployBudgetAccount({ chain, client, keys, wallet }) {
  const ownerWallet = wallet(keys.owner);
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
  const [event] = parseEventLogs({
    abi: artifact('BasicFactory').abi,
    eventName: 'BloxCloned',
    logs: (await mined(client, clone.hash)).logs,
  });
  const account = event?.args.clone;
  assert.ok(account, 'Factory mint did not emit a clone');
  const token = await deploy(
    client,
    ownerWallet,
    tokenCode.abi,
    tokenCode.bytecode.object,
    [account, SUPPLY]
  );
  const budget = await deploy(
    client,
    ownerWallet,
    budgetCode.abi,
    budgetCode.bytecode.object,
    [account, token, CAP, PERIOD_CAP, ONE_DAY, [keys.merchant.address]]
  );
  return { addresses, account, token, budget };
}

export async function runBudgetLocal({ port = 8545 } = {}) {
  const local = await localChain(port);
  const { client, keys } = local;
  const deployed = await deployBudgetAccount(local);
  const ctx = budgetContext({
    client,
    chain: local.chain,
    relay: local.wallet(keys.relay),
    ...deployed,
    signers: { owner: keys.owner, agent: keys.agent, approver: keys.approver },
  });
  const setup = await configureBudgetAccount(ctx, {
    agent: keys.agent.address,
    approver: keys.approver.address,
  });
  const balanceOf = (address) =>
    client.readContract({
      address: ctx.token,
      abi: tokenCode.abi,
      functionName: 'balanceOf',
      args: [address],
    });
  const merchant = keys.merchant.address;
  const payment = (amount, label, to = merchant) => ({
    merchant: to,
    amount: usd(amount),
    orderId: orderIdFrom(label),
  });
  assert.equal(
    await client.readContract({
      address: ctx.token,
      abi: tokenCode.abi,
      functionName: 'allowance',
      args: [ctx.account, ctx.budget],
    }),
    2n ** 256n - 1n
  );

  // Outcome 1: a listed merchant under both caps settles at once on the agent's signature.
  const allowed = await agentPay(ctx, payment('40', 'order-1'));
  assert.equal(allowed.status, 'COMPLETED');
  assert.equal(await balanceOf(merchant), usd('40'));
  const repeated = await agentPay(ctx, payment('10', 'order-1'));
  assert.equal(repeated.status, 'FAILED');
  assert.equal(repeated.error, 'OrderAlreadySettled');

  // The agent alone cannot go over either cap.
  const overCap = await agentPay(ctx, payment('150', 'order-over-cap'));
  assert.equal(overCap.status, 'FAILED');
  assert.equal(overCap.error, 'OverCap');
  const nearPeriodCap = await agentPay(ctx, payment('100', 'order-2'));
  assert.equal(nearPeriodCap.status, 'COMPLETED');
  const overPeriodCap = await agentPay(ctx, payment('20', 'order-3'));
  assert.equal(overPeriodCap.status, 'FAILED');
  assert.equal(overPeriodCap.error, 'OverPeriodCap');
  assert.equal((await readBudget(ctx)).remainingThisPeriod, usd('10'));
  assert.equal(await balanceOf(merchant), usd('140'));

  // Nor can the agent's signature skip the hold for a large payment.
  const skipHold = await onChainRevert(
    client,
    ctx.relay,
    {
      address: ctx.account,
      abi: ctx.guard.abi,
      functionName: 'requestAndApproveExecution',
      args: [
        await agentPaymentMeta(
          ctx,
          payment('500', 'order-skip-hold'),
          selectors.payLarge
        ),
      ],
    },
    ctx.errorAbi
  );
  assert.equal(skipHold.error, 'NoPermission');

  // Outcome 2: an over-cap payment is held; the approver approves one and cancels another.
  const held = await requestHold(ctx, payment('500', 'order-large-1'));
  const approved = await relayHoldDecision(
    ctx,
    'approve',
    await signHoldDecision(ctx, 'approver', held.txId, 'approve')
  );
  assert.equal(approved.status, 'COMPLETED');
  assert.equal(await balanceOf(merchant), usd('640'));
  const block = await client.getBlock({ blockTag: 'latest' });
  assert.ok(block.timestamp < held.releaseTime, 'Approved before releaseTime');

  const heldToCancel = await requestHold(ctx, payment('300', 'order-large-2'));
  const cancelled = await relayHoldDecision(
    ctx,
    'cancel',
    await signHoldDecision(ctx, 'approver', heldToCancel.txId, 'cancel')
  );
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(await balanceOf(merchant), usd('640'));

  // The agent cannot approve its own hold.
  const heldForAgent = await requestHold(ctx, payment('200', 'order-large-3'));
  const agentApproves = await onChainRevert(
    client,
    ctx.relay,
    {
      address: ctx.account,
      abi: ctx.guard.abi,
      functionName: 'approveTimeLockExecutionWithMetaTx',
      args: [
        await signHoldDecision(ctx, 'agent', heldForAgent.txId, 'approve'),
      ],
    },
    ctx.errorAbi
  );
  assert.equal(agentApproves.error, 'SignerNotAuthorized');

  // After the hold period, neither the agent key nor the relay key can settle it directly.
  await local.fund(keys.agent.address, '1');
  await client.request({
    method: 'evm_increaseTime',
    params: [Number(ONE_DAY) + 1],
  });
  await client.request({ method: 'evm_mine', params: [] });
  const directApprove = (key) =>
    onChainRevert(
      client,
      local.wallet(key),
      {
        address: ctx.account,
        abi: ctx.guard.abi,
        functionName: 'approveTimeLockExecution',
        args: [heldForAgent.txId],
      },
      ctx.errorAbi
    );
  const agentAfterRelease = await directApprove(keys.agent);
  const relayAfterRelease = await directApprove(keys.relay);
  assert.equal(agentAfterRelease.error, 'NoPermission');
  assert.equal(relayAfterRelease.error, 'NoPermission');
  assert.equal((await readHold(ctx, heldForAgent.txId)).status, 'PENDING');
  const lateCancel = await relayHoldDecision(
    ctx,
    'cancel',
    await signHoldDecision(ctx, 'approver', heldForAgent.txId, 'cancel')
  );
  assert.equal(lateCancel.status, 'CANCELLED');

  // Outcome 3: a merchant that is not listed fails on chain.
  const stranger = keys.stranger.address;
  const unknownMerchant = await agentPay(
    ctx,
    payment('5', 'order-4', stranger)
  );
  assert.equal(unknownMerchant.status, 'FAILED');
  assert.equal(unknownMerchant.error, 'UnknownMerchant');
  assert.equal(await balanceOf(stranger), 0n);

  // Budget's rules are fixed at deployment, so changing them means whitelisting another Budget.
  // Neither the approver nor the agent can sign that; the account still points at one Budget.
  const otherBudget = await deploy(
    client,
    local.wallet(keys.owner),
    budgetCode.abi,
    budgetCode.bytecode.object,
    [ctx.account, ctx.token, usd('1000'), usd('1000'), ONE_DAY, [stranger]]
  );
  const repoint = [
    {
      actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
      data: encodeAddTargetToWhitelist(
        client,
        ctx.addresses.GuardControllerDefinitions,
        selectors.pay,
        otherBudget
      ),
    },
  ];
  const changeRules = async (signerName) =>
    onChainRevert(
      client,
      ctx.relay,
      {
        address: ctx.account,
        abi: ctx.guard.abi,
        functionName: 'guardConfigBatchRequestAndApprove',
        args: [await configBatchMeta(ctx, ctx[signerName], 'guard', repoint)],
      },
      ctx.errorAbi
    );
  const approverChangesRules = await changeRules('approver');
  const agentChangesRules = await changeRules('agent');
  assert.equal(approverChangesRules.error, 'SignerNotAuthorized');
  assert.equal(agentChangesRules.error, 'SignerNotAuthorized');
  assert.deepEqual(
    (await ctx.reader.getFunctionWhitelistTargets(selectors.pay)).map((a) =>
      a.toLowerCase()
    ),
    [ctx.budget.toLowerCase()]
  );

  assert.equal(
    await client.getTransactionCount({ address: keys.approver.address }),
    0
  );
  assert.equal(await balanceOf(ctx.account), SUPPLY - usd('640'));
  return {
    chainId: await client.getChainId(),
    account: ctx.account,
    budget: ctx.budget,
    token: ctx.token,
    setup,
    outcome1: { allowed, repeated, overCap, nearPeriodCap, overPeriodCap },
    holdCannotBeSkipped: skipHold,
    outcome2: {
      held: { txId: held.txId, releaseTime: held.releaseTime, approved },
      cancelled: { txId: heldToCancel.txId, cancelled },
      agentApproves,
      afterRelease: {
        agent: agentAfterRelease,
        relay: relayAfterRelease,
        lateCancel,
      },
    },
    outcome3: { unknownMerchant },
    rulesCannotBeChanged: {
      approver: approverChangesRules,
      agent: agentChangesRules,
    },
    approverSentTransactions: 0,
    merchantBalance: await balanceOf(merchant),
    accountBalance: await balanceOf(ctx.account),
  };
}

try {
  const result = await runBudgetLocal({
    port: Number(process.argv[2] ?? 8545),
  });
  process.stdout.write(
    `${JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
