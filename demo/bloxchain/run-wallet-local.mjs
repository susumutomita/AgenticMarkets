// The wallet service over HTTP against a local Anvil chain only (Plan.md task 4): the agent pays
// through the API, the Bot side signs hold decisions with the approver key in its own context,
// and the service relays them.
// Usage: node demo/bloxchain/run-wallet-local.mjs [port]
// Needs `forge build` in contracts/ and `anvil --host 127.0.0.1 --chain-id 31337 --hardfork osaka`.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { budgetContext, signHoldDecision, tokenCode } from './budget.mjs';
import { configuredLocalBudget, usd } from './local-budget.mjs';
import { startWalletServer } from './wallet-server.mjs';
import { json } from './wallet-service.mjs';

export async function runWalletLocal({ port = 8545 } = {}) {
  const { local, deployed } = await configuredLocalBudget(port);
  const { client, keys, privateKeys } = local;
  const agentToken = randomBytes(24).toString('hex');
  const botToken = randomBytes(24).toString('hex');
  const holds = [];
  const server = await startWalletServer(
    {
      rpcUrl: `http://127.0.0.1:${port}`,
      chainId: 31337,
      account: deployed.account,
      budget: deployed.budget,
      token: deployed.token,
      fromBlock: 0n,
      relayKey: privateKeys.relay,
      agentKey: privateKeys.agent,
      agentTokens: new Map([[agentToken, 'openbot']]),
      botToken,
      port: 0,
    },
    { notify: async (hold) => holds.push(hold) }
  );
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (method, path, { token = agentToken, body } = {}) => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : json.stringify(body),
      });
      return {
        status: response.status,
        body: json.parse(await response.text()),
      };
    };
    const pay = (amount, orderId, merchant = keys.merchant.address) =>
      call('POST', '/payments', {
        body: { merchant, amount: usd(amount).toString(), orderId },
      });
    // The Bot's side: it holds the approver key and no relay key.
    const bot = budgetContext({
      client,
      chain: local.chain,
      readAs: keys.approver.address,
      ...deployed,
      signers: { approver: keys.approver, agent: keys.agent },
    });
    const decide = async (txId, decision, signer = 'approver') =>
      call('POST', `/holds/${txId}/${decision}`, {
        token: botToken,
        body: { meta: await signHoldDecision(bot, signer, txId, decision) },
      });

    const balance = await call('GET', '/balance');
    assert.equal(balance.status, 200);
    assert.equal(balance.body.perPaymentCap, usd('100'));

    // Outcome 1: within both caps, settled at once.
    const immediate = await pay('40', 'order-1');
    assert.equal(immediate.status, 201);
    assert.equal(immediate.body.route, 'immediate');
    assert.equal(immediate.body.status, 'COMPLETED');

    // Outcome 2: over the cap, held, then approved by the approver's signature.
    const held = await pay('500', 'order-large-1');
    assert.equal(held.status, 202);
    assert.equal(held.body.route, 'held');
    assert.equal(held.body.notified, true);
    assert.equal(holds.at(-1).txId, held.body.txId);
    const approved = await decide(held.body.txId, 'approve');
    assert.equal(approved.status, 201);
    assert.equal(approved.body.status, 'COMPLETED');
    const settled = await call('GET', `/payments/${held.body.txId}`);
    assert.equal(settled.body.status, 'COMPLETED');

    // ...or cancelled.
    const heldToCancel = await pay('300', 'order-large-2');
    const cancelled = await decide(heldToCancel.body.txId, 'cancel');
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'CANCELLED');

    // The agent's token cannot relay a decision, and an agent-signed approval is refused on chain
    // even when it arrives with the bot token. The relay does not send it.
    const heldForAgent = await pay('200', 'order-large-3');
    const agentTokenDecides = await call(
      'POST',
      `/holds/${heldForAgent.body.txId}/approve`,
      {
        body: {
          meta: await signHoldDecision(
            bot,
            'agent',
            heldForAgent.body.txId,
            'approve'
          ),
        },
      }
    );
    assert.equal(agentTokenDecides.status, 403);
    const relayNonce = await client.getTransactionCount({
      address: keys.relay.address,
    });
    const agentSigned = await decide(
      heldForAgent.body.txId,
      'approve',
      'agent'
    );
    assert.equal(agentSigned.status, 422);
    assert.equal(agentSigned.body.status, 'REVERTED');
    assert.equal(agentSigned.body.error, 'SignerNotAuthorized');
    assert.equal(
      await client.getTransactionCount({ address: keys.relay.address }),
      relayNonce
    );
    assert.equal((await decide(heldForAgent.body.txId, 'cancel')).status, 200);

    // Outcome 3: a merchant that is not listed fails on chain, small or large. A large one is
    // not held and the owner is not asked to approve it.
    const unknown = await pay('5', 'order-2', keys.stranger.address);
    assert.equal(unknown.status, 422);
    assert.equal(unknown.body.status, 'FAILED');
    assert.equal(unknown.body.error, 'UnknownMerchant');
    const holdsBefore = holds.length;
    const unknownLarge = await pay('500', 'order-3', keys.stranger.address);
    assert.equal(unknownLarge.status, 422);
    assert.equal(unknownLarge.body.route, 'immediate');
    assert.equal(unknownLarge.body.error, 'UnknownMerchant');
    assert.equal(holds.length, holdsBefore);

    const receipts = await call('GET', '/receipts');
    assert.deepEqual(
      receipts.body.receipts.map(({ amount, large }) => [amount, large]),
      [
        [usd('40'), false],
        [usd('500'), true],
      ]
    );
    const merchantBalance = await client.readContract({
      address: deployed.token,
      abi: tokenCode.abi,
      functionName: 'balanceOf',
      args: [keys.merchant.address],
    });
    assert.equal(merchantBalance, usd('540'));
    assert.equal(
      await client.getTransactionCount({ address: keys.approver.address }),
      0
    );
    return {
      account: deployed.account,
      budget: deployed.budget,
      responses: {
        balance: balance.status,
        immediate: [immediate.status, immediate.body.status],
        held: [held.status, held.body.route, held.body.txId],
        approved: [approved.status, approved.body.status],
        cancelled: [cancelled.status, cancelled.body.status],
        agentTokenDecides: agentTokenDecides.status,
        agentSigned: [agentSigned.status, agentSigned.body.error],
        unknownMerchant: [unknown.status, unknown.body.error],
        unknownMerchantLarge: [unknownLarge.status, unknownLarge.body.error],
        receipts: receipts.body.receipts.length,
      },
      holdsNotified: holds.length,
      merchantBalance,
    };
  } finally {
    server.close();
  }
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
