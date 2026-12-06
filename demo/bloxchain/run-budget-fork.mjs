// The public testnet scripts against a local Anvil fork of Base Sepolia (Plan.md task 8). The fork
// reads the official Bloxchain contracts from the testnet, but every transaction stays on the
// local fork: nothing is sent to the public network. Keys are generated per run and funded with
// anvil_setBalance, then passed through the same BUDGET_* variables the owner sets.
// Usage: node demo/bloxchain/run-budget-fork.mjs [port]
// Needs `forge build` in contracts/ and
// `anvil --fork-url https://sepolia.base.org --host 127.0.0.1 --port 8545`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, formatEther, http, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { tokenCode } from './budget.mjs';
import {
  refuseBudgetTestnet,
  runBudgetTestnet,
  setupBudgetTestnet,
} from './testnet-budget.mjs';
import { officialTestnet, testnetConfigFromEnv } from './testnet-config.mjs';

const NETWORK = 'base-sepolia';
const cli = fileURLToPath(new URL('./budget-testnet.mjs', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'budget-fork-'));
const recordPath = (name) => join(scratch, `${name}.json`);

/** A log that fails the step on its nth line, to stop a run part way. */
const failingLog = (lines, n) => (line) => {
  lines.push(line);
  if (lines.length === n) throw new Error(`stopped after ${n} lines`);
};

export async function runBudgetFork({ port = 8545 } = {}) {
  const network = officialTestnet(NETWORK);
  const rpcUrl = `http://127.0.0.1:${port}`;
  const client = createPublicClient({
    transport: http(rpcUrl, { retryCount: 0, timeout: 60_000 }),
  });
  // Refuse anything but a local Anvil fork of this testnet before any anvil_* call.
  assert.match(
    await client.request({ method: 'web3_clientVersion' }),
    /anvil/i
  );
  assert.equal(await client.getChainId(), network.chainId);
  const keys = Object.fromEntries(
    ['owner', 'relay', 'agent', 'approver', 'recovery', 'merchant'].map(
      (role) => [role, generatePrivateKey()]
    )
  );
  const addressOf = (role) => privateKeyToAccount(keys[role]).address;
  const env = {
    BUDGET_NETWORK: NETWORK,
    BUDGET_RPC_URL: rpcUrl,
    BUDGET_RECORD: recordPath('main'),
    BUDGET_OWNER_KEY: keys.owner,
    BUDGET_RELAY_KEY: keys.relay,
    BUDGET_AGENT: addressOf('agent'),
    BUDGET_APPROVER: addressOf('approver'),
    BUDGET_RECOVERY: addressOf('recovery'),
    BUDGET_MERCHANT: addressOf('merchant'),
    BUDGET_AGENT_KEY: keys.agent,
    BUDGET_APPROVER_KEY: keys.approver,
  };
  const config = (vars, step) => testnetConfigFromEnv(vars, step);

  // Unfunded and without BUDGET_SEND: the check reports the shortfall and nothing is sent.
  const dry = await setupBudgetTestnet(config(env, 'setup'));
  assert.equal(dry.sent, false);
  assert.ok(dry.plan.funding.every(({ ok }) => !ok));
  // Unfunded with BUDGET_SEND=1: refused before the first transaction.
  await assert.rejects(
    setupBudgetTestnet(config({ ...env, BUDGET_SEND: '1' }, 'setup')),
    /Fund these wallets/
  );
  assert.equal(
    await client.getTransactionCount({ address: addressOf('owner') }),
    0
  );

  for (const role of ['owner', 'relay']) {
    await client.request({
      method: 'anvil_setBalance',
      params: [addressOf(role), `0x${parseEther('1').toString(16)}`],
    });
  }
  const send = { ...env, BUDGET_SEND: '1' };

  // A setup that stops after its second configuration batch keeps what it sent, and a run
  // refuses that record.
  const broken = { ...send, BUDGET_RECORD: recordPath('stopped-setup') };
  await assert.rejects(
    setupBudgetTestnet(config(broken, 'setup'), {
      log: failingLog([], 6),
    }),
    /stopped after 6 lines/
  );
  const half = JSON.parse(readFileSync(broken.BUDGET_RECORD, 'utf8'));
  assert.equal(half.complete, false);
  assert.deepEqual(
    half.setup.map(({ step }) => step),
    ['mint', 'token', 'budget', 'configure-1', 'configure-2']
  );
  await assert.rejects(
    runBudgetTestnet(config(broken, 'run')),
    /did not finish/
  );

  const lines = [];
  const setup = await setupBudgetTestnet(config(send, 'setup'), {
    log: (line) => lines.push(line),
  });
  // A second setup on the same record path is refused before sending.
  await assert.rejects(
    setupBudgetTestnet(config(send, 'setup')),
    /already exists/
  );
  const dryRun = await runBudgetTestnet(config(env, 'run'));
  assert.equal(dryRun.sent, false);

  // A run that stops part way records the transactions it sent.
  await assert.rejects(
    runBudgetTestnet(config(send, 'run'), { log: failingLog([], 2) }),
    /stopped after 2 lines/
  );
  const stopped = JSON.parse(readFileSync(send.BUDGET_RECORD, 'utf8')).runs;
  assert.equal(stopped.length, 1);
  assert.equal(stopped[0].complete, false);
  assert.deepEqual(Object.keys(stopped[0].sent), ['immediate', 'largeHeld']);
  // The request sent to be refused waits for a finished payment run.
  await assert.rejects(
    refuseBudgetTestnet(config(send, 'refuse')),
    /no finished payment run/
  );

  // Receipts read 3 blocks per eth_getLogs call, to exercise the paging a public RPC needs.
  const paged = config(send, 'run');
  const run = await runBudgetTestnet(
    { ...paged, network: { ...paged.network, logRange: 3n } },
    { log: (line) => lines.push(line) }
  );
  assert.equal(run.run.complete, true);
  assert.deepEqual(run.run.recorded, {
    immediate: 'COMPLETED',
    largeHeld: 'PENDING',
    largeApproved: 'COMPLETED',
    cancelHeld: 'PENDING',
    cancelled: 'CANCELLED',
    agentSignedHeld: 'PENDING',
    agentSignedHoldCancelled: 'CANCELLED',
    unknownMerchant: 'FAILED (UnknownMerchant)',
    unknownMerchantLarge: 'FAILED (UnknownMerchant)',
  });
  // A run with the agent key in the relay's place is refused before connecting.
  await assert.rejects(
    runBudgetTestnet(config({ ...send, BUDGET_RELAY_KEY: keys.agent }, 'run')),
    /BUDGET_RELAY_KEY is for/
  );

  // The request sent to be refused: the agent signs a payLarge to skip the hold. Without
  // BUDGET_SEND nothing is sent; one stopped right after sending keeps its hash, unfinished.
  const merchantBalance = () =>
    client.readContract({
      address: setup.record.token,
      abi: tokenCode.abi,
      functionName: 'balanceOf',
      args: [addressOf('merchant')],
    });
  const merchantBefore = await merchantBalance();
  const dryRefuse = await refuseBudgetTestnet(config(env, 'refuse'));
  assert.equal(dryRefuse.sent, false);
  await assert.rejects(
    refuseBudgetTestnet(config(send, 'refuse'), { log: failingLog([], 1) }),
    /stopped after 1 lines/
  );
  const refused = await refuseBudgetTestnet(config(send, 'refuse'), {
    log: (line) => lines.push(line),
  });
  assert.equal(refused.refusal.result, 'REVERTED (NoPermission)');
  assert.equal(
    refused.refusal.caller.toLowerCase(),
    addressOf('relay').toLowerCase()
  );
  const refusals = JSON.parse(
    readFileSync(send.BUDGET_RECORD, 'utf8')
  ).refusals;
  assert.deepEqual(
    refusals.map(({ complete }) => complete),
    [false, true]
  );
  for (const { tx } of refusals) {
    const receipt = await client.getTransactionReceipt({ hash: tx });
    assert.equal(receipt.status, 'reverted');
    assert.equal(receipt.from.toLowerCase(), addressOf('relay').toLowerCase());
  }
  assert.equal(await merchantBalance(), merchantBefore);
  // The approver key in the agent's place is refused before connecting.
  await assert.rejects(
    refuseBudgetTestnet(
      config({ ...send, BUDGET_AGENT_KEY: keys.approver }, 'refuse')
    ),
    /BUDGET_AGENT_KEY is for/
  );

  // The owner's command itself, with BUDGET_SEND=1, on a new record: it must finish and must
  // print no key.
  const viaCli = { ...process.env, ...send, BUDGET_RECORD: recordPath('cli') };
  const output = ['setup', 'run', 'refuse', 'links'].map((step) => {
    const result = spawnSync(process.execPath, [cli, step], {
      env: viaCli,
      encoding: 'utf8',
      timeout: 300_000,
    });
    assert.equal(result.status, 0, `${step}: ${result.stderr}`);
    return result.stdout + result.stderr;
  });
  for (const key of Object.values(keys)) {
    assert.ok(
      output.every((text) => !text.includes(key.slice(2))),
      'A key reached the output'
    );
  }
  assert.match(output[0], /WALLET_FROM_BLOCK=\d+/);
  assert.match(
    output[1],
    /unknownMerchant: FAILED \(UnknownMerchant\) https:\/\/sepolia\.basescan\.org\/tx\//
  );
  assert.match(
    output[2],
    /agentSkipsHold: REVERTED \(NoPermission\) https:\/\/sepolia\.basescan\.org\/tx\//
  );
  assert.match(
    output[3],
    /\| Rejected on chain: 5 DUSD to an unlisted merchant \| FAILED \(UnknownMerchant\) \|/
  );
  assert.match(output[3], /sent by the relay \| REVERTED \(NoPermission\) \|/);

  // Gas used per sender and per setup step. The ETH paid is at the fork's own fee, not the
  // testnet's: multiply the gas by the testnet's gas price for the real cost.
  const gasOf = async (hash) => client.getTransactionReceipt({ hash });
  const setupGas = {};
  for (const { step, tx } of setup.record.setup) {
    setupGas[step] = (await gasOf(tx)).gasUsed;
  }
  const spent = {};
  for (const hash of [
    ...setup.record.setup.map(({ tx }) => tx),
    ...Object.values(run.run.sent),
    ...refusals.map(({ tx }) => tx),
  ]) {
    const receipt = await gasOf(hash);
    const from = receipt.from.toLowerCase();
    const role = from === addressOf('owner').toLowerCase() ? 'owner' : 'relay';
    assert.equal(from, addressOf(role).toLowerCase(), `Sender ${from}`);
    spent[role] ??= { transactions: 0, gasUsed: 0n, paidAtForkFee: 0n };
    spent[role].transactions += 1;
    spent[role].gasUsed += receipt.gasUsed;
    spent[role].paidAtForkFee += receipt.gasUsed * receipt.effectiveGasPrice;
  }
  for (const value of Object.values(spent)) {
    value.paidAtForkFee = formatEther(value.paidAtForkFee);
  }
  return {
    network: NETWORK,
    account: setup.record.account,
    budget: setup.record.budget,
    setupGas,
    runSent: Object.keys(run.run.sent).length,
    notSent: run.run.notSent,
    refusal: refused.refusal.result,
    refusalGas: (await gasOf(refused.refusal.tx)).gasUsed,
    merchantReceived: run.run.merchantReceived,
    spent,
    links: lines,
  };
}

try {
  const result = await runBudgetFork({
    port: Number(process.argv[2] ?? 8545),
  });
  process.stdout.write(
    `${JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
