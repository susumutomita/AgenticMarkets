// The wallet service over HTTP against a local Anvil chain only (Plan.md task 4): the agent pays
// through the API, the Bot side signs hold decisions with the approver key in its own context,
// and the service relays them. The steps and their checks live in wallet-outcomes.mjs.
// Usage: node demo/bloxchain/run-wallet-local.mjs [port]
// Needs `forge build` in contracts/ and `anvil --host 127.0.0.1 --chain-id 31337 --hardfork osaka`.
import assert from 'node:assert/strict';
import { configuredLocalBudget, usd } from './local-budget.mjs';
import { runWalletOutcomes } from './wallet-outcomes.mjs';

export async function runWalletLocal({ port = 8545 } = {}) {
  const { local, deployed } = await configuredLocalBudget(port);
  const { client, keys, privateKeys } = local;
  const result = await runWalletOutcomes({
    client,
    chain: local.chain,
    service: {
      rpcUrl: `http://127.0.0.1:${port}`,
      chainId: 31337,
      account: deployed.account,
      budget: deployed.budget,
      token: deployed.token,
      fromBlock: 0n,
      relayKey: privateKeys.relay,
      agentKey: privateKeys.agent,
    },
    approverKey: privateKeys.approver,
    merchant: keys.merchant.address,
    stranger: keys.stranger.address,
    orderPrefix: 'local',
  });
  // A fresh approver key: it never sent a transaction, in this run or before.
  assert.equal(
    await client.getTransactionCount({ address: keys.approver.address }),
    0
  );
  assert.equal(result.merchantReceived, usd('540'));
  return { account: deployed.account, budget: deployed.budget, ...result };
}

try {
  const result = await runWalletLocal({
    port: Number(process.argv[2] ?? 8545),
  });
  process.stdout.write(
    `${JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
