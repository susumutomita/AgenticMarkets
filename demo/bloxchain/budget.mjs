// The budget account (Plan.md): wires a Bloxchain governed account to the Budget contract and
// performs the payment steps. Nothing here assumes a local chain or holds keys of its own: the
// caller passes the clients, the account, the contract addresses and only the signers it has.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ALL_ERROR_ABI,
  BasicFactory,
  EngineBlox,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  explainError,
  GAS_ENVELOPE,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GuardConfigActionType,
  GuardController,
  RoleConfigActionType,
  RuntimeRBAC,
  TxAction,
  TxStatus,
  txIdFromReceipt,
} from '@bloxchain/sdk';
import {
  encodeAbiParameters,
  isHex,
  keccak256,
  maxUint256,
  parseAbiParameters,
  parseEventLogs,
  parseUnits,
  toFunctionSelector,
  toHex,
} from 'viem';
import {
  BATCH_OVERHEAD_GAS,
  GUARD_BATCH_GAS,
  grant,
  innerOutcome,
  metaSigner,
  onChainRevert,
  ownerBatch,
  SEND_GAS,
} from './account-kit.mjs';
import { artifact, mined } from './governed.mjs';

const PAY = 'pay(address,uint256,bytes32)';
const PAY_LARGE = 'payLarge(address,uint256,bytes32)';
const APPROVE = 'approve(address,uint256)';
export const selectors = {
  pay: toFunctionSelector(PAY),
  payLarge: toFunctionSelector(PAY_LARGE),
  approve: toFunctionSelector(APPROVE),
};
export const AGENT_ROLE_NAME = 'AGENT_ROLE';
export const APPROVER_ROLE_NAME = 'APPROVER_ROLE';
export const agentRole = keccak256(toHex(AGENT_ROLE_NAME));
export const approverRole = keccak256(toHex(APPROVER_ROLE_NAME));
const paymentOperation = keccak256(toHex('BUDGET_PAYMENT'));
const allowanceOperation = keccak256(toHex('BUDGET_ALLOWANCE'));
const CALL_GAS = 200_000n;

export const ONE_DAY = 86_400n;
/** DemoToken has 6 decimals, like USDC. */
export const usd = (value) => parseUnits(value, 6);
/** The demo's rules: up to 100 DUSD a payment and 150 DUSD a day without approval. */
export const DEMO_RULES = {
  paymentCap: usd('100'),
  periodCap: usd('150'),
  period: ONE_DAY,
};
/**
 * Gas limits the relay commits to in configureBudgetAccount: one guard batch, four role batches
 * and the allowance. A wallet needs gas limit times fee in its balance before each send.
 */
export const SETUP_RELAY_GAS =
  GUARD_BATCH_GAS +
  BATCH_OVERHEAD_GAS +
  4n * (GAS_ENVELOPE.roleConfigBatch + BATCH_OVERHEAD_GAS) +
  SEND_GAS;

const compiled = (name) =>
  JSON.parse(
    readFileSync(
      new URL(`../../contracts/out/${name}.sol/${name}.json`, import.meta.url),
      'utf8'
    )
  );
export const budgetCode = compiled('Budget');
export const tokenCode = compiled('DemoToken');
const errorsOf = ({ abi }) => abi.filter(({ type }) => type === 'error');
export const errorAbi = [
  ...ALL_ERROR_ABI,
  ...errorsOf(budgetCode),
  ...errorsOf(tokenCode),
];

const paymentArgs = ({ merchant, amount, orderId }) =>
  encodeAbiParameters(parseAbiParameters('address, uint256, bytes32'), [
    merchant,
    amount,
    orderId,
  ]);

/** A bytes32 order id: kept as is when already 32 bytes of hex, otherwise the hash of the label. */
export function orderIdFrom(label) {
  assert.equal(typeof label, 'string');
  assert.ok(label.length > 0, 'Order id must not be empty');
  return isHex(label) && label.length === 66 ? label : keccak256(toHex(label));
}

async function deployContract(client, wallet, code, args, timeout) {
  const tx = await wallet.deployContract({
    abi: code.abi,
    bytecode: code.bytecode.object,
    args,
  });
  const receipt = await mined(client, tx, timeout);
  assert.ok(receipt.contractAddress, `No contract address in ${tx}`);
  return { address: receipt.contractAddress, tx, block: receipt.blockNumber };
}

/**
 * Mints an account from `factory` for the owner (the wallet that sends), then deploys DemoToken,
 * whose whole supply the account holds, and a Budget for the account. Nothing is configured yet.
 * `onTx(step, hash)` hears each transaction once it is mined.
 */
export async function deployBudget({
  client,
  chain,
  ownerWallet,
  factory,
  mintGas,
  relay,
  recovery,
  merchants,
  supply,
  rules = DEMO_RULES,
  receiptTimeout,
  onTx = () => undefined,
}) {
  const owner = ownerWallet.account.address;
  const minter = new BasicFactory(client, ownerWallet, factory, chain, mintGas);
  const clone = await minter.cloneBlox(
    {
      initialOwner: owner,
      broadcaster: relay,
      recovery,
      timeLockPeriodSec: ONE_DAY,
    },
    { from: owner }
  );
  const minted = await mined(client, clone.hash, receiptTimeout);
  onTx('mint', clone.hash);
  const [event] = parseEventLogs({
    abi: artifact('BasicFactory').abi,
    eventName: 'BloxCloned',
    logs: minted.logs,
  });
  const account = event?.args.clone;
  assert.ok(account, 'Factory mint did not emit a clone');
  const token = await deployContract(
    client,
    ownerWallet,
    tokenCode,
    [account, supply],
    receiptTimeout
  );
  onTx('token', token.tx);
  const budget = await deployContract(
    client,
    ownerWallet,
    budgetCode,
    [
      account,
      token.address,
      rules.paymentCap,
      rules.periodCap,
      rules.period,
      merchants,
    ],
    receiptTimeout
  );
  onTx('budget', budget.tx);
  return {
    account,
    token: token.address,
    budget: budget.address,
    fromBlock: budget.block,
    txs: { mint: clone.hash, token: token.tx, budget: budget.tx },
  };
}

/**
 * The context the payment steps use. `relay` is a wallet client for the account's broadcaster,
 * absent in a process that only signs decisions;
 * `signers` holds only the keys this process may sign with (owner, agent, approver).
 * `receiptTimeout` (ms) bounds each wait for a receipt; a public RPC may need more than 30 s.
 * `logRange` is the most blocks one eth_getLogs call may cover; unset means no limit.
 */
export function budgetContext({
  client,
  chain,
  relay,
  readAs = relay?.account.address,
  addresses,
  account,
  budget,
  token,
  signers = {},
  receiptTimeout,
  logRange,
}) {
  const ctx = {
    client,
    chain,
    relay,
    addresses,
    account,
    budget,
    token,
    receiptTimeout,
    logRange,
    errorAbi,
    guard: new GuardController(client, relay, account, chain),
    roles: new RuntimeRBAC(client, relay, account, chain),
    // The account answers getTransaction only to a role holder: the relay by default, or the
    // approver for a process that holds no relay key (the Bot).
    reader: new GuardController(client, undefined, account, chain, readAs),
  };
  for (const [name, key] of Object.entries(signers)) {
    ctx[name] = metaSigner(ctx, key);
  }
  return ctx;
}

const requireSigner = (ctx, name) =>
  assert.ok(ctx[name], `This process holds no ${name} key`);

/**
 * One-time setup, signed by the owner: register the payment functions and the token allowance,
 * create the agent and approver roles, and let the Budget pull from the account.
 * `onTx(step, hash)` hears each transaction once it is mined, before the next one is sent.
 */
export async function configureBudgetAccount(
  ctx,
  { agent, approver },
  { onTx = () => undefined } = {}
) {
  requireSigner(ctx, 'owner');
  const definition = ctx.addresses.GuardControllerDefinitions;
  const rbacDefinition = ctx.addresses.RuntimeRBACDefinitions;
  const register = (signature, operation, actions) => ({
    actionType: GuardConfigActionType.REGISTER_FUNCTION,
    data: encodeRegisterFunction(
      ctx.client,
      definition,
      signature,
      operation,
      actions
    ),
  });
  const whitelist = (selector, target) => ({
    actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
    data: encodeAddTargetToWhitelist(ctx.client, definition, selector, target),
  });
  const role = (name, wallet) => [
    {
      actionType: RoleConfigActionType.CREATE_ROLE,
      data: encodeCreateRole(ctx.client, rbacDefinition, name, 1n),
    },
    {
      actionType: RoleConfigActionType.ADD_WALLET,
      data: encodeAddWallet(
        ctx.client,
        rbacDefinition,
        keccak256(toHex(name)),
        wallet
      ),
    },
  ];
  const { pay, payLarge, approve } = selectors;
  const steps = [
    [
      'guard',
      [
        register(PAY, 'BUDGET_PAYMENT', [
          TxAction.SIGN_META_REQUEST_AND_APPROVE,
          TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
        ]),
        // No request-and-approve action: a large payment can only enter as a held request.
        register(PAY_LARGE, 'BUDGET_PAYMENT', [
          TxAction.EXECUTE_TIME_DELAY_REQUEST,
          TxAction.EXECUTE_TIME_DELAY_APPROVE,
          TxAction.EXECUTE_TIME_DELAY_CANCEL,
          TxAction.SIGN_META_APPROVE,
          TxAction.SIGN_META_CANCEL,
          TxAction.EXECUTE_META_APPROVE,
          TxAction.EXECUTE_META_CANCEL,
        ]),
        register(APPROVE, 'BUDGET_ALLOWANCE', [
          TxAction.SIGN_META_REQUEST_AND_APPROVE,
          TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
        ]),
        whitelist(pay, ctx.budget),
        whitelist(payLarge, ctx.budget),
        whitelist(approve, ctx.token),
      ],
    ],
    [
      'roles',
      [
        ...role(AGENT_ROLE_NAME, agent),
        grant(
          ctx,
          agentRole,
          GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
          [TxAction.SIGN_META_REQUEST_AND_APPROVE],
          [GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR]
        ),
        grant(
          ctx,
          agentRole,
          pay,
          [TxAction.SIGN_META_REQUEST_AND_APPROVE],
          [pay]
        ),
      ],
    ],
    [
      'roles',
      [
        ...role(APPROVER_ROLE_NAME, approver),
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
      ],
    ],
    [
      'roles',
      [
        grant(
          ctx,
          EngineBlox.BROADCASTER_ROLE,
          pay,
          [TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
          [pay]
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
        grant(
          ctx,
          EngineBlox.BROADCASTER_ROLE,
          approve,
          [TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
          [approve]
        ),
      ],
    ],
    [
      'roles',
      [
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
          EngineBlox.OWNER_ROLE,
          approve,
          [TxAction.SIGN_META_REQUEST_AND_APPROVE],
          [approve]
        ),
      ],
    ],
  ];
  const batches = [];
  for (const [kind, actions] of steps) {
    const { receipt, outcome } = await ownerBatch(ctx, kind, actions);
    onTx(`configure-${batches.length + 1}`, receipt.transactionHash);
    assert.equal(
      outcome.status,
      'COMPLETED',
      `${kind} batch: ${outcome.error}`
    );
    batches.push(receipt.transactionHash);
  }
  const allowance = await relaySigned(
    ctx,
    await ctx.owner.forNew({
      handler: GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
      action: TxAction.SIGN_META_REQUEST_AND_APPROVE,
      target: ctx.token,
      selector: approve,
      params: encodeAbiParameters(parseAbiParameters('address, uint256'), [
        ctx.budget,
        maxUint256,
      ]),
      gas: CALL_GAS,
      operation: allowanceOperation,
    })
  );
  if (allowance.tx) onTx('allowance', allowance.tx);
  assert.equal(allowance.status, 'COMPLETED', `allowance: ${allowance.error}`);
  return { batches, allowance };
}

/**
 * Sends a signed meta-tx from the relay key. A call the account would revert is not sent: it
 * comes back as REVERTED with the account's error name, and the relay spends no gas on it.
 */
async function relay(ctx, functionName, meta) {
  const request = {
    address: ctx.account,
    abi: [...ctx.guard.abi, ...ctx.errorAbi],
    functionName,
    args: [meta],
    gas: SEND_GAS,
  };
  try {
    await ctx.client.simulateContract({
      ...request,
      account: ctx.relay.account,
    });
  } catch (error) {
    const explained = explainError(error, { abi: ctx.errorAbi });
    if (explained?.kind !== 'revert') throw error;
    return { status: 'REVERTED', error: explained.errorName };
  }
  const hash = await ctx.relay.writeContract(request);
  const receipt = await mined(ctx.client, hash, ctx.receiptTimeout);
  return { tx: hash, ...innerOutcome(receipt, ctx.account, ctx.errorAbi) };
}

const relaySigned = (ctx, meta) =>
  relay(ctx, 'requestAndApproveExecution', meta);

/** The agent's one-step signature for a payment function; nothing is sent. */
export function agentPaymentMeta(ctx, payment, selector = selectors.pay) {
  requireSigner(ctx, 'agent');
  return ctx.agent.forNew({
    handler: GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
    action: TxAction.SIGN_META_REQUEST_AND_APPROVE,
    target: ctx.budget,
    selector,
    params: paymentArgs(payment),
    gas: CALL_GAS,
    operation: paymentOperation,
  });
}

/** A payment the agent signs alone. Budget enforces the merchant list and both caps. */
export async function agentPay(ctx, payment) {
  return relaySigned(ctx, await agentPaymentMeta(ctx, payment));
}

/**
 * The agent signs a payLarge to settle in one step, skipping the hold, and the relay sends it
 * straight to the account, as a bypassed or broken wallet service could. The account refuses it
 * (NoPermission) and the transaction is mined as reverted. Nothing is sent unless the simulation
 * names that refusal. `onSent` hears the hash before the receipt wait.
 */
export async function agentSkipsHold(ctx, payment, { onSent } = {}) {
  requireSigner(ctx, 'agent');
  return onChainRevert(
    ctx.client,
    ctx.relay,
    {
      address: ctx.account,
      abi: ctx.guard.abi,
      functionName: 'requestAndApproveExecution',
      args: [await agentPaymentMeta(ctx, payment, selectors.payLarge)],
    },
    ctx.errorAbi,
    { expect: 'NoPermission', timeout: ctx.receiptTimeout, onSent }
  );
}

/** Holds a payment above the caps as a payLarge request; the relay key sends it. */
export async function requestHold(ctx, payment) {
  const tx = await ctx.guard.executeWithTimeLock(
    ctx.budget,
    0n,
    selectors.payLarge,
    paymentArgs(payment),
    CALL_GAS,
    paymentOperation,
    { from: ctx.relay.account.address, gas: SEND_GAS }
  );
  const receipt = await mined(ctx.client, tx.hash, ctx.receiptTimeout);
  const txId = txIdFromReceipt(receipt, { address: ctx.account });
  const hold = await readHold(ctx, txId);
  assert.equal(hold.status, 'PENDING');
  return { tx: tx.hash, ...hold };
}

const statusName = (status) =>
  Object.keys(TxStatus).find((name) => TxStatus[name] === Number(status));

export async function readHold(ctx, txId) {
  const record = await ctx.reader.getTransaction(txId);
  return {
    txId,
    status: statusName(record.status),
    releaseTime: record.releaseTime,
    requester: record.params.requester,
  };
}

const decisions = {
  approve: {
    handler: GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
    action: TxAction.SIGN_META_APPROVE,
    send: 'approveTimeLockExecutionWithMetaTx',
  },
  cancel: {
    handler: GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR,
    action: TxAction.SIGN_META_CANCEL,
    send: 'cancelTimeLockExecutionWithMetaTx',
  },
};

/** The approver (or owner) signs a decision on a held payment. No transaction is sent here. */
export function signHoldDecision(ctx, signerName, txId, decision) {
  requireSigner(ctx, signerName);
  const { handler, action } = decisions[decision];
  return ctx[signerName].forExisting(txId, handler, action);
}

/** The relay sends a signed decision. The signature, not this process, carries the authority. */
export function relayHoldDecision(ctx, decision, meta) {
  return relay(ctx, decisions[decision].send, meta);
}

/**
 * Every settled payment, read from Budget's Paid events since `fromBlock`. A public RPC serves
 * only so many blocks per eth_getLogs call (200 on Base Sepolia's), so with ctx.logRange set the
 * range is read in pieces of that many blocks.
 */
export async function readReceipts(ctx, fromBlock = 0n) {
  const latest = await ctx.client.getBlockNumber();
  const span = ctx.logRange ?? latest - fromBlock + 1n;
  const logs = [];
  for (let start = fromBlock; start <= latest; start += span) {
    const end = start + span - 1n < latest ? start + span - 1n : latest;
    logs.push(
      ...(await ctx.client.getContractEvents({
        address: ctx.budget,
        abi: budgetCode.abi,
        eventName: 'Paid',
        fromBlock: start,
        toBlock: end,
      }))
    );
  }
  return logs.map(({ args, transactionHash, blockNumber }) => ({
    merchant: args.merchant,
    amount: args.amount,
    orderId: args.orderId,
    large: args.large,
    tx: transactionHash,
    block: blockNumber,
  }));
}

/** The on-chain steps the wallet service needs, bound to one account. */
export function walletChain(ctx, { fromBlock = 0n } = {}) {
  const onChain = (payment) => ({
    ...payment,
    orderId: orderIdFrom(payment.orderId),
  });
  return {
    readBudget: () => readBudget(ctx),
    isMerchant: (merchant) =>
      ctx.client.readContract({
        address: ctx.budget,
        abi: budgetCode.abi,
        functionName: 'merchants',
        args: [merchant],
      }),
    pay: (payment) => agentPay(ctx, onChain(payment)),
    hold: (payment) => requestHold(ctx, onChain(payment)),
    readHold: (txId) => readHold(ctx, txId),
    decide: (decision, meta) => relayHoldDecision(ctx, decision, meta),
    receipts: () => readReceipts(ctx, fromBlock),
  };
}

/** What the agent can see: the account's balance and what it may still pay alone. */
export async function readBudget(ctx) {
  const read = (address, abi, functionName, args = []) =>
    ctx.client.readContract({ address, abi, functionName, args });
  const budgetAbi = budgetCode.abi;
  const [balance, perPaymentCap, periodCap, remainingThisPeriod, periodLength] =
    await Promise.all([
      read(ctx.token, tokenCode.abi, 'balanceOf', [ctx.account]),
      read(ctx.budget, budgetAbi, 'perPaymentCap'),
      read(ctx.budget, budgetAbi, 'periodCap'),
      read(ctx.budget, budgetAbi, 'remainingThisPeriod'),
      read(ctx.budget, budgetAbi, 'periodLength'),
    ]);
  return {
    balance,
    perPaymentCap,
    periodCap,
    remainingThisPeriod,
    periodLength,
  };
}
