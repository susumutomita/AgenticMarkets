// The budget account on a public testnet (Plan.md task 8): `setupBudgetTestnet` mints an account
// from the official Bloxchain factory and configures it; `runBudgetTestnet` sends the three payment
// outcomes through the wallet service; `refuseBudgetTestnet` sends one request the account
// refuses, so that a reverted transaction exists. Each checks everything it can before sending,
// and sends nothing unless config.send is true. The deployment record holds addresses and
// transaction hashes only, never a key.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  http,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { SEND_GAS } from './account-kit.mjs';
import {
  agentSkipsHold,
  budgetContext,
  configureBudgetAccount,
  DEMO_RULES,
  deployBudget,
  orderIdFrom,
  readBudget,
  SETUP_RELAY_GAS,
  usd,
} from './budget.mjs';
import { assertDistinct } from './testnet-config.mjs';
import { runWalletOutcomes } from './wallet-outcomes.mjs';

export const TESTNET_SUPPLY = usd('1000000');
const RECEIPT_TIMEOUT = 180_000;
const RETRIES = 3;
/** Each contract deployment is given this much gas in the funding check. */
const DEPLOY_GAS = 3_000_000n;
/** The run sends nine transactions from the relay, each with SEND_GAS. */
const RUN_RELAY_GAS = 9n * SEND_GAS;
/**
 * Balance needed = gas limit x max fee x this margin. The margin covers fee movement during the
 * run and the L1 data fee that OP-stack testnets charge on top of gas.
 */
const FEE_MARGIN = 2n;

const record = {
  read: (path) => JSON.parse(readFileSync(path, 'utf8')),
  write: (path, value, flag) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(value, bigints, 2)}\n`, { flag });
  },
};
function bigints(_, value) {
  return typeof value === 'bigint' ? value.toString() : value;
}

export const txLink = (network, hash) => `${network.explorer}/tx/${hash}`;
export const addressLink = (network, address) =>
  `${network.explorer}/address/${address}`;

/** Clients for the testnet, after checking the RPC's chain and the official contracts. */
export async function connectTestnet({ network, rpcUrl }) {
  const chain = {
    ...network.chain,
    rpcUrls: { default: { http: [rpcUrl] } },
  };
  const transport = () =>
    http(rpcUrl, { retryCount: RETRIES, timeout: 30_000 });
  const client = createPublicClient({ chain, transport: transport() });
  const chainId = await client.getChainId();
  if (chainId !== network.chainId) {
    throw new Error(
      `The RPC serves chain ${chainId}, not ${network.name} (${network.chainId})`
    );
  }
  for (const [name, address] of Object.entries(network.addresses)) {
    const code = await client.getCode({ address });
    if (!code || code === '0x') {
      throw new Error(`No official ${name} at ${address} on ${network.name}`);
    }
  }
  const wallet = (key) =>
    createWalletClient({
      chain,
      account: privateKeyToAccount(key),
      transport: transport(),
    });
  return { chain, client, wallet };
}

/** Each wallet's balance against gas limit x max fee x margin. */
async function fundingCheck(client, needs) {
  const { maxFeePerGas } = await client.estimateFeesPerGas();
  const rows = [];
  for (const { role, address, gas } of needs) {
    const balance = await client.getBalance({ address });
    const required = gas * maxFeePerGas * FEE_MARGIN;
    rows.push({
      role,
      address,
      balance: formatEther(balance),
      required: formatEther(required),
      ok: balance >= required,
    });
  }
  return { maxFeePerGas, rows };
}

function refuseUnfunded(funding) {
  const short = funding.rows.filter(({ ok }) => !ok);
  if (short.length > 0) {
    throw new Error(
      `Fund these wallets with testnet ETH first: ${short
        .map(
          (r) => `${r.role} ${r.address} has ${r.balance}, needs ${r.required}`
        )
        .join('; ')}`
    );
  }
}

/**
 * Mints the account and configures it. Without config.send it only checks and returns the plan.
 * `log` hears each line of progress; keys never reach it.
 */
export async function setupBudgetTestnet(
  config,
  { log = () => undefined } = {}
) {
  const { network } = config;
  const owner = privateKeyToAccount(config.ownerKey);
  const relay = privateKeyToAccount(config.relayKey);
  const roles = {
    owner: owner.address,
    relay: relay.address,
    agent: config.agent,
    approver: config.approver,
    recovery: config.recovery,
  };
  assertDistinct({ ...roles, merchant: config.merchant });
  if (existsSync(config.recordPath)) {
    throw new Error(
      `${config.recordPath} already exists. Move it away or set BUDGET_RECORD to a new path; a new run mints a new account.`
    );
  }
  const { chain, client, wallet } = await connectTestnet(config);
  const funding = await fundingCheck(client, [
    {
      role: 'owner',
      address: owner.address,
      gas: network.mintGas + 2n * DEPLOY_GAS,
    },
    { role: 'relay', address: relay.address, gas: SETUP_RELAY_GAS },
  ]);
  const plan = {
    network: network.name,
    chainId: network.chainId,
    rpcUrl: config.rpcUrl,
    official: network.addresses,
    roles,
    merchant: config.merchant,
    rules: { ...DEMO_RULES, supply: TESTNET_SUPPLY },
    funding: funding.rows,
    recordPath: config.recordPath,
  };
  if (!config.send) return { sent: false, plan };
  refuseUnfunded(funding);

  const setup = [];
  const heard = (step, tx) => {
    setup.push({ step, tx });
    log(`${step}: ${txLink(network, tx)}`);
  };
  const result = {
    network: network.name,
    chainId: network.chainId,
    explorer: network.explorer,
    official: network.addresses,
    complete: false,
    roles,
    merchant: config.merchant,
    rules: { ...DEMO_RULES, supply: TESTNET_SUPPLY },
    setup,
    runs: [],
  };
  try {
    const deployed = await deployBudget({
      client,
      chain,
      ownerWallet: wallet(config.ownerKey),
      factory: network.addresses.factory,
      mintGas: network.mintGas,
      relay: relay.address,
      recovery: config.recovery,
      merchants: [config.merchant],
      supply: TESTNET_SUPPLY,
      rules: DEMO_RULES,
      receiptTimeout: RECEIPT_TIMEOUT,
      onTx: heard,
    });
    Object.assign(result, {
      account: deployed.account,
      token: deployed.token,
      budget: deployed.budget,
      fromBlock: deployed.fromBlock,
    });
    log(`account: ${addressLink(network, deployed.account)}`);
    const ctx = budgetContext({
      client,
      chain,
      relay: wallet(config.relayKey),
      addresses: network.addresses,
      account: deployed.account,
      budget: deployed.budget,
      token: deployed.token,
      signers: { owner },
      receiptTimeout: RECEIPT_TIMEOUT,
    });
    await configureBudgetAccount(
      ctx,
      { agent: config.agent, approver: config.approver },
      { onTx: heard }
    );
    const budget = await readBudget(ctx);
    assert.equal(budget.balance, TESTNET_SUPPLY);
    assert.equal(budget.perPaymentCap, DEMO_RULES.paymentCap);
    result.complete = true;
  } catch (error) {
    // Keep what was sent: the links are the only way to find a half-made account.
    if (setup.length > 0) {
      result.error = error.shortMessage ?? error.message;
      record.write(config.recordPath, result, 'wx');
    }
    throw error;
  }
  record.write(config.recordPath, result, 'wx');
  return { sent: true, plan, record: result };
}

/**
 * The finished deployment record for this network, after checking that each key given matches
 * the role the record names. `keys` maps a role to its private key.
 */
function finishedDeployment(config, keys) {
  const { network } = config;
  if (!existsSync(config.recordPath)) {
    throw new Error(
      `No deployment record at ${config.recordPath}. Run the setup first.`
    );
  }
  const deployment = record.read(config.recordPath);
  if (deployment.chainId !== network.chainId) {
    throw new Error(
      `${config.recordPath} is for ${deployment.network}, not ${network.name}`
    );
  }
  if (deployment.complete !== true) {
    throw new Error(
      `The setup recorded in ${config.recordPath} did not finish. Move it away and set up again.`
    );
  }
  const addresses = {};
  for (const [role, key] of Object.entries(keys)) {
    const { address } = privateKeyToAccount(key);
    if (address.toLowerCase() !== deployment.roles[role].toLowerCase()) {
      throw new Error(
        `BUDGET_${role.toUpperCase()}_KEY is for ${address}, but the account's ${role} is ${deployment.roles[role]}`
      );
    }
    addresses[role] = address;
  }
  return { deployment, addresses };
}

/**
 * The three outcomes through the wallet service, on the account in the deployment record.
 * Without config.send it only checks and returns the plan.
 */
export async function runBudgetTestnet(config, { log = () => undefined } = {}) {
  const { network } = config;
  const { deployment, addresses: keys } = finishedDeployment(config, {
    relay: config.relayKey,
    agent: config.agentKey,
    approver: config.approverKey,
  });
  const { chain, client } = await connectTestnet(config);
  const ctx = budgetContext({
    client,
    chain,
    readAs: keys.relay,
    account: deployment.account,
    budget: deployment.budget,
    token: deployment.token,
    logRange: network.logRange,
  });
  const budget = await readBudget(ctx);
  const funding = await fundingCheck(client, [
    { role: 'relay', address: keys.relay, gas: RUN_RELAY_GAS },
  ]);
  const plan = {
    network: network.name,
    account: deployment.account,
    budget: {
      balance: budget.balance,
      remainingThisPeriod: budget.remainingThisPeriod,
    },
    funding: funding.rows,
  };
  if (!config.send) return { sent: false, plan };
  refuseUnfunded(funding);

  const startBlock = await client.getBlockNumber();
  const at = new Date().toISOString();
  const run = {
    at,
    fromBlock: startBlock,
    complete: false,
    sent: {},
    recorded: {},
  };
  deployment.runs.push(run);
  try {
    const outcome = await runWalletOutcomes({
      client,
      chain,
      service: {
        rpcUrl: config.rpcUrl,
        chainId: network.chainId,
        account: deployment.account,
        budget: deployment.budget,
        token: deployment.token,
        fromBlock: startBlock,
        relayKey: config.relayKey,
        agentKey: config.agentKey,
        retryCount: RETRIES,
        receiptTimeout: RECEIPT_TIMEOUT,
        logRange: network.logRange,
      },
      approverKey: config.approverKey,
      merchant: deployment.merchant,
      // Any address outside the list will do; its key is thrown away.
      stranger: privateKeyToAccount(generatePrivateKey()).address,
      orderPrefix: `testnet-${at}`,
      immediate: '10',
      onTx: (step, tx, recorded) => {
        run.sent[step] = tx;
        run.recorded[step] = recorded;
        log(`${step}: ${recorded} ${txLink(network, tx)}`);
      },
    });
    Object.assign(run, {
      complete: true,
      notSent: outcome.notSent,
      merchantReceived: outcome.merchantReceived,
    });
  } catch (error) {
    run.error = error.shortMessage ?? error.message;
    throw error;
  } finally {
    // A run that sent anything is recorded, finished or not.
    if (Object.keys(run.sent).length > 0) {
      record.write(config.recordPath, deployment, 'w');
    }
  }
  return { sent: true, plan, run };
}

const REFUSAL = {
  step: 'agentSkipsHold',
  request:
    'The agent signs a 500 DUSD payLarge to settle in one step; the relay sends it straight to the account',
  expected: 'The account reverts it with NoPermission',
};

/**
 * One request that the account refuses, sent on purpose so that a failed transaction exists on
 * the explorer: the agent signs a 500 DUSD payLarge to settle in one step, skipping the hold, and
 * the relay sends it straight to the account (agentSkipsHold). The wallet service never sends
 * this request. It is a step of its own and needs a finished payment run first, because whether
 * Base Sepolia mines a transaction that reverts is not proven; one that is never mined may hold
 * the relay's next nonce, and only this step's record is left unfinished. The account's
 * NoPermission names the relay as the caller: payLarge has no one-step action, so no role can
 * hold one. Without config.send it only checks.
 */
export async function refuseBudgetTestnet(
  config,
  { log = () => undefined } = {}
) {
  const { network } = config;
  const { deployment, addresses } = finishedDeployment(config, {
    relay: config.relayKey,
    agent: config.agentKey,
  });
  if (!deployment.runs.some(({ complete }) => complete === true)) {
    throw new Error(
      `${config.recordPath} has no finished payment run. Run the payments first (make budget_testnet_run): this request may hold the relay's nonce if it is never mined.`
    );
  }
  const { chain, client, wallet } = await connectTestnet(config);
  const funding = await fundingCheck(client, [
    { role: 'relay', address: addresses.relay, gas: SEND_GAS },
  ]);
  const plan = {
    network: network.name,
    account: deployment.account,
    request: REFUSAL.request,
    expected: REFUSAL.expected,
    funding: funding.rows,
  };
  if (!config.send) return { sent: false, plan };
  refuseUnfunded(funding);

  const ctx = budgetContext({
    client,
    chain,
    relay: wallet(config.relayKey),
    account: deployment.account,
    budget: deployment.budget,
    token: deployment.token,
    signers: { agent: privateKeyToAccount(config.agentKey) },
    receiptTimeout: RECEIPT_TIMEOUT,
  });
  const at = new Date().toISOString();
  const refusal = { at, step: REFUSAL.step, complete: false };
  deployment.refusals ??= [];
  deployment.refusals.push(refusal);
  try {
    const refused = await agentSkipsHold(
      ctx,
      {
        merchant: deployment.merchant,
        amount: usd('500'),
        orderId: orderIdFrom(`testnet-${at}-skip-hold`),
      },
      {
        onSent: (tx) => {
          refusal.tx = tx;
          log(`${REFUSAL.step}: sent ${txLink(network, tx)}`);
        },
      }
    );
    Object.assign(refusal, {
      complete: true,
      result: `REVERTED (${refused.error})`,
      // The address the account names as lacking permission: the relay that sent the call.
      caller: refused.args?.caller,
    });
    log(`${REFUSAL.step}: ${refusal.result} ${txLink(network, refusal.tx)}`);
  } catch (error) {
    refusal.error = error.shortMessage ?? error.message;
    throw error;
  } finally {
    // A sent request is recorded, mined or not: its hash is the only way to find it.
    if (refusal.tx) record.write(config.recordPath, deployment, 'w');
  }
  return { sent: true, plan, refusal };
}

/** The non-secret wallet service settings for a deployment record. */
export function walletServiceEnv(deployment, rpcUrl) {
  return [
    `WALLET_RPC_URL=${rpcUrl}`,
    `WALLET_CHAIN_ID=${deployment.chainId}`,
    `WALLET_ACCOUNT=${deployment.account}`,
    `WALLET_BUDGET=${deployment.budget}`,
    `WALLET_TOKEN=${deployment.token}`,
    `WALLET_FROM_BLOCK=${deployment.fromBlock}`,
  ];
}
