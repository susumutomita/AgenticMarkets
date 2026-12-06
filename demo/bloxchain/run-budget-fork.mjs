// The public testnet scripts against a local Anvil fork of that testnet (Plan.md task 8). The fork
// reads the official Bloxchain contracts from the testnet, but every transaction stays on the
// local fork: nothing is sent to the public network. Keys are generated per run and funded with
// anvil_setBalance, then passed through the same BUDGET_* variables the owner sets.
// Usage: node demo/bloxchain/run-budget-fork.mjs [network] [port]
// Needs `forge build` in contracts/ and, for Base Sepolia,
// `anvil --fork-url https://sepolia.base.org --host 127.0.0.1 --port 8545`.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicClient, formatEther, http, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { runBudgetTestnet, setupBudgetTestnet } from './testnet-budget.mjs';
import { officialTestnet, testnetConfigFromEnv } from './testnet-config.mjs';

export async function runBudgetFork({ name = 'base-sepolia', port = 8545 }) {
  const network = officialTestnet(name);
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
    BUDGET_NETWORK: name,
    BUDGET_RPC_URL: rpcUrl,
    BUDGET_RECORD: join(
      mkdtempSync(join(tmpdir(), 'budget-fork-')),
      'record.json'
    ),
    BUDGET_OWNER_KEY: keys.owner,
    BUDGET_RELAY_KEY: keys.relay,
    BUDGET_AGENT: addressOf('agent'),
    BUDGET_APPROVER: addressOf('approver'),
    BUDGET_RECOVERY: addressOf('recovery'),
    BUDGET_MERCHANT: addressOf('merchant'),
    BUDGET_AGENT_KEY: keys.agent,
    BUDGET_APPROVER_KEY: keys.approver,
  };

  // Unfunded and without BUDGET_SEND: the check reports the shortfall and nothing is sent.
  const dry = await setupBudgetTestnet(testnetConfigFromEnv(env, 'setup'));
  assert.equal(dry.sent, false);
  assert.ok(dry.plan.funding.every(({ ok }) => !ok));
  // Unfunded with BUDGET_SEND=1: refused before the first transaction.
  await assert.rejects(
    setupBudgetTestnet(
      testnetConfigFromEnv({ ...env, BUDGET_SEND: '1' }, 'setup')
    ),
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
  const lines = [];
  const setup = await setupBudgetTestnet(testnetConfigFromEnv(send, 'setup'), {
    log: (line) => lines.push(line),
  });
  // A second setup on the same record path is refused before sending.
  await assert.rejects(
    setupBudgetTestnet(testnetConfigFromEnv(send, 'setup')),
    /already exists/
  );
  const dryRun = await runBudgetTestnet(testnetConfigFromEnv(env, 'run'));
  assert.equal(dryRun.sent, false);
  const run = await runBudgetTestnet(testnetConfigFromEnv(send, 'run'), {
    log: (line) => lines.push(line),
  });
  // A run with the agent key in the relay's place is refused before connecting.
  await assert.rejects(
    runBudgetTestnet(
      testnetConfigFromEnv({ ...send, BUDGET_RELAY_KEY: keys.agent }, 'run')
    ),
    /BUDGET_RELAY_KEY is for/
  );

  // Gas used per sender. The ETH paid is at the fork's own fee, not the testnet's: multiply the
  // gas by the testnet's gas price for the real cost.
  const hashes = [
    ...setup.record.setup.map(({ tx }) => tx),
    ...Object.values(run.run.sent),
  ];
  const spent = {};
  for (const hash of hashes) {
    const receipt = await client.getTransactionReceipt({ hash });
    const from = receipt.from.toLowerCase();
    const role = from === addressOf('owner').toLowerCase() ? 'owner' : 'relay';
    assert.equal(
      from,
      addressOf(role).toLowerCase(),
      `Unexpected sender ${from}`
    );
    spent[role] ??= { transactions: 0, gasUsed: 0n, paidAtForkFee: 0n };
    spent[role].transactions += 1;
    spent[role].gasUsed += receipt.gasUsed;
    spent[role].paidAtForkFee += receipt.gasUsed * receipt.effectiveGasPrice;
  }
  for (const value of Object.values(spent)) {
    value.paidAtForkFee = formatEther(value.paidAtForkFee);
  }
  return {
    network: name,
    account: setup.record.account,
    budget: setup.record.budget,
    setupTransactions: setup.record.setup.length,
    runSent: Object.keys(run.run.sent).length,
    notSent: run.run.notSent,
    merchantReceived: run.run.merchantReceived,
    spent,
    links: lines,
  };
}

try {
  const result = await runBudgetFork({
    name: process.argv[2] ?? 'base-sepolia',
    port: Number(process.argv[3] ?? 8545),
  });
  process.stdout.write(
    `${JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
