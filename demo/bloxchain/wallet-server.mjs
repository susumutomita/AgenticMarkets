// Starts the wallet service (Plan.md task 4) on 127.0.0.1.
// Usage: node demo/bloxchain/wallet-server.mjs, with the WALLET_* variables that configFromEnv
// reads set in the environment. This process holds the relay key and the agent key only. The
// owner's and the approver's keys never enter it: a hold decision arrives already signed.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { budgetContext, walletChain } from './budget.mjs';
import { configFromEnv, createWalletService } from './wallet-service.mjs';

/** Until the Bot exists (task 5), a new hold is announced on the service's own log. */
export const logHold = async (hold) => {
  process.stdout.write(
    `Hold ${hold.txId}: ${hold.amount} to ${hold.merchant} for ${hold.agent} awaits approval\n`
  );
};

export async function startWalletServer(
  config,
  { notify = logHold, host = '127.0.0.1' } = {}
) {
  const chain = defineChain({
    id: config.chainId,
    name: `Chain ${config.chainId}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [config.rpcUrl] } },
  });
  // A public RPC drops calls now and then; config.retryCount lets the testnet run retry them.
  const transport = () =>
    http(config.rpcUrl, {
      retryCount: config.retryCount ?? 0,
      timeout: 20_000,
    });
  const client = createPublicClient({ chain, transport: transport() });
  const actualChainId = await client.getChainId();
  if (actualChainId !== config.chainId) {
    throw new Error(
      `RPC serves chain ${actualChainId}, not WALLET_CHAIN_ID ${config.chainId}`
    );
  }
  const relay = createWalletClient({
    chain,
    account: privateKeyToAccount(config.relayKey),
    transport: transport(),
  });
  const ctx = budgetContext({
    client,
    chain,
    relay,
    addresses: {},
    account: config.account,
    budget: config.budget,
    token: config.token,
    signers: { agent: privateKeyToAccount(config.agentKey) },
    receiptTimeout: config.receiptTimeout,
    logRange: config.logRange,
  });
  const server = createServer(
    createWalletService({
      chain: walletChain(ctx, { fromBlock: config.fromBlock }),
      agentTokens: config.agentTokens,
      botToken: config.botToken,
      notify,
    })
  );
  server.listen(config.port, host);
  await once(server, 'listening');
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const server = await startWalletServer(configFromEnv(process.env));
    const { address, port } = server.address();
    process.stdout.write(
      `Wallet service listening on http://${address}:${port}\n`
    );
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
