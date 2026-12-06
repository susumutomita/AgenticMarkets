// The owner's command for the public testnet (Plan.md task 8). It reads only the BUDGET_*
// variables, prints only addresses, balances and transaction links, and sends nothing unless
// BUDGET_SEND=1.
// Usage:
//   node demo/bloxchain/budget-testnet.mjs setup   mint and configure an account
//   node demo/bloxchain/budget-testnet.mjs run     the three payment outcomes on that account
//   node demo/bloxchain/budget-testnet.mjs refuse  one request the account refuses, mined as reverted
//   node demo/bloxchain/budget-testnet.mjs links   the README's evidence table from the record
// Needs `forge build` in contracts/. The variables are listed in testnet-config.mjs.
import { readFileSync } from 'node:fs';
import {
  refuseBudgetTestnet,
  runBudgetTestnet,
  setupBudgetTestnet,
  walletServiceEnv,
} from './testnet-budget.mjs';
import { testnetConfigFromEnv } from './testnet-config.mjs';
import { markdownEvidence } from './testnet-links.mjs';

const print = (line) => process.stdout.write(`${line}\n`);
const show = (value) =>
  print(
    JSON.stringify(
      value,
      (_, v) => (typeof v === 'bigint' ? v.toString() : v),
      2
    )
  );

async function main(step) {
  const config = testnetConfigFromEnv(process.env, step);
  if (step === 'links') {
    process.stdout.write(
      markdownEvidence(JSON.parse(readFileSync(config.recordPath, 'utf8')))
    );
    return;
  }
  const send = {
    setup: setupBudgetTestnet,
    run: runBudgetTestnet,
    refuse: refuseBudgetTestnet,
  }[step];
  const result = await send(config, { log: print });
  show(result.plan);
  if (!result.sent) {
    print('Checked only; nothing was sent. Set BUDGET_SEND=1 to send.');
    return;
  }
  print(`Recorded in ${config.recordPath}`);
  if (step === 'setup') {
    print('Wallet service settings (no keys):');
    for (const line of walletServiceEnv(result.record, config.rpcUrl)) {
      print(line);
    }
  } else if (step === 'run') {
    print(
      `Not sent, refused before sending: ${JSON.stringify(result.run.notSent)}`
    );
  }
}

const step = process.argv[2];
if (!['setup', 'run', 'refuse', 'links'].includes(step)) {
  console.error(
    'Usage: node demo/bloxchain/budget-testnet.mjs setup|run|refuse|links'
  );
  process.exitCode = 2;
} else {
  try {
    await main(step);
  } catch (error) {
    // The message only: a viem error's details can carry the request, not the keys, but the
    // message is all the owner needs.
    console.error(`${step} failed: ${error.shortMessage ?? error.message}`);
    process.exitCode = 1;
  }
}
