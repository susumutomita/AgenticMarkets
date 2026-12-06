// The three payment outcomes through the wallet service's HTTP API, against an account that is
// already configured. Shared by the local Anvil run and the public testnet run: the caller brings
// the chain, the keys and the order ids, and gets back the responses and every transaction sent.
// The Bot's side (the approver key) signs decisions in its own context; the service relays them.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';
import { budgetContext, signHoldDecision, tokenCode, usd } from './budget.mjs';
import { startWalletServer } from './wallet-server.mjs';
import { json } from './wallet-service.mjs';

/**
 * @param service the wallet service config without tokens or port: rpcUrl, chainId, account,
 *   budget, token, fromBlock, relayKey, agentKey, and optionally retryCount, receiptTimeout and
 *   logRange.
 * @param approverKey the Bot's key; it signs decisions and never enters the service.
 * @param merchant a listed merchant; stranger an address that is not listed.
 * @param orderPrefix makes order ids unique per run, since Budget refuses a settled order id.
 * @param immediate the DUSD amount paid within the caps.
 * @param onTx hears (step, hash, recorded) as soon as each response with a transaction comes
 *   back, so a failure later in the run does not lose the earlier transactions. `recorded` is the
 *   account's own record of the call, such as COMPLETED, PENDING or FAILED (UnknownMerchant).
 */
export async function runWalletOutcomes({
  client,
  chain,
  service,
  approverKey,
  merchant,
  stranger,
  orderPrefix,
  immediate = '40',
  onTx = () => undefined,
}) {
  const sent = {};
  const recorded = {};
  const heard = (step, response) => {
    const { tx, status, error } = response.body ?? {};
    if (tx) {
      sent[step] = tx;
      recorded[step] = error ? `${status} (${error})` : status;
      onTx(step, tx, recorded[step]);
    }
    return response;
  };
  const agentToken = randomBytes(24).toString('hex');
  const botToken = randomBytes(24).toString('hex');
  const holds = [];
  const approver = privateKeyToAccount(approverKey);
  const agent = privateKeyToAccount(service.agentKey);
  const relayAddress = privateKeyToAccount(service.relayKey).address;
  const balanceOf = (address) =>
    client.readContract({
      address: service.token,
      abi: tokenCode.abi,
      functionName: 'balanceOf',
      args: [address],
    });
  const nonceOf = (address) => client.getTransactionCount({ address });
  const merchantBefore = await balanceOf(merchant);
  const approverNonce = await nonceOf(approver.address);
  const server = await startWalletServer(
    {
      ...service,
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
    const pay = (amount, label, to = merchant) =>
      call('POST', '/payments', {
        body: {
          merchant: to,
          amount: usd(amount).toString(),
          orderId: `${orderPrefix}-${label}`,
        },
      });
    // The Bot's side: it holds the approver key and no relay key.
    const bot = budgetContext({
      client,
      chain,
      readAs: approver.address,
      account: service.account,
      budget: service.budget,
      token: service.token,
      signers: { approver, agent },
    });
    const decide = async (txId, decision, signer = 'approver') =>
      call('POST', `/holds/${txId}/${decision}`, {
        token: botToken,
        body: { meta: await signHoldDecision(bot, signer, txId, decision) },
      });

    const balance = await call('GET', '/balance');
    assert.equal(balance.status, 200);
    assert.ok(
      balance.body.remainingThisPeriod >= usd(immediate),
      `Only ${balance.body.remainingThisPeriod} left in this period; the immediate payment needs ${usd(immediate)}`
    );

    // Outcome 1: within both caps, settled at once.
    const paid = heard('immediate', await pay(immediate, 'immediate'));
    assert.equal(paid.status, 201);
    assert.equal(paid.body.route, 'immediate');
    assert.equal(paid.body.status, 'COMPLETED');

    // Outcome 2: over the cap, held, then approved by the approver's signature...
    const held = heard('largeHeld', await pay('500', 'large-approved'));
    assert.equal(held.status, 202);
    assert.equal(held.body.route, 'held');
    assert.equal(held.body.notified, true);
    assert.equal(holds.at(-1).txId, held.body.txId);
    const approved = heard(
      'largeApproved',
      await decide(held.body.txId, 'approve')
    );
    assert.equal(approved.status, 201);
    assert.equal(approved.body.status, 'COMPLETED');
    const settled = await call('GET', `/payments/${held.body.txId}`);
    assert.equal(settled.body.status, 'COMPLETED');

    // ...or cancelled.
    const heldToCancel = heard(
      'cancelHeld',
      await pay('300', 'large-cancelled')
    );
    assert.equal(heldToCancel.status, 202);
    const cancelled = heard(
      'cancelled',
      await decide(heldToCancel.body.txId, 'cancel')
    );
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'CANCELLED');

    // The agent's token cannot relay a decision, and an agent-signed approval is refused on chain
    // even when it arrives with the bot token. The relay does not send it.
    const heldForAgent = heard(
      'agentSignedHeld',
      await pay('200', 'large-agent-signed')
    );
    assert.equal(heldForAgent.status, 202);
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
    const relayNonce = await nonceOf(relayAddress);
    const agentSigned = await decide(
      heldForAgent.body.txId,
      'approve',
      'agent'
    );
    assert.equal(agentSigned.status, 422);
    assert.equal(agentSigned.body.status, 'REVERTED');
    assert.equal(agentSigned.body.error, 'SignerNotAuthorized');
    assert.equal(await nonceOf(relayAddress), relayNonce);
    const agentHoldCancelled = heard(
      'agentSignedHoldCancelled',
      await decide(heldForAgent.body.txId, 'cancel')
    );
    assert.equal(agentHoldCancelled.status, 200);

    // Outcome 3: a merchant that is not listed fails on chain, small or large. A large one is
    // not held and the owner is not asked to approve it.
    const unknown = heard(
      'unknownMerchant',
      await pay('5', 'unknown-small', stranger)
    );
    assert.equal(unknown.status, 422);
    assert.equal(unknown.body.status, 'FAILED');
    assert.equal(unknown.body.error, 'UnknownMerchant');
    const holdsBefore = holds.length;
    const unknownLarge = heard(
      'unknownMerchantLarge',
      await pay('500', 'unknown-large', stranger)
    );
    assert.equal(unknownLarge.status, 422);
    assert.equal(unknownLarge.body.route, 'immediate');
    assert.equal(unknownLarge.body.error, 'UnknownMerchant');
    assert.equal(holds.length, holdsBefore);

    // Only the two settled payments reached the merchant, and the Bot's key sent nothing.
    const receipts = await call('GET', '/receipts');
    assert.deepEqual(
      receipts.body.receipts.map(({ amount, large }) => [amount, large]),
      [
        [usd(immediate), false],
        [usd('500'), true],
      ]
    );
    const merchantBalance = await balanceOf(merchant);
    assert.equal(merchantBalance - merchantBefore, usd(immediate) + usd('500'));
    assert.equal(await nonceOf(approver.address), approverNonce);

    return {
      sent,
      recorded,
      // Refused when the relay simulated it: no transaction exists for these.
      notSent: {
        agentTokenDecides: agentTokenDecides.status,
        agentSignedApproval: agentSigned.body.error,
      },
      responses: {
        balance: balance.status,
        immediate: [paid.status, paid.body.status],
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
      merchantReceived: merchantBalance - merchantBefore,
    };
  } finally {
    server.close();
  }
}
