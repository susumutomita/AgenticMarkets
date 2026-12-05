// The wallet service (Plan.md task 4): the HTTP API an agent calls to pay from its budget account.
// It decides only the route. A payment within both caps goes to Budget.pay on the agent's
// signature; anything above them becomes a held payLarge request. The chain enforces the rules,
// so a refused payment comes back as the chain's error, never as a success.
// This module talks to the chain only through the `chain` object it is given, and imports nothing
// but Node built-ins, so its tests run without a chain or the Bloxchain packages.
import { timingSafeEqual } from 'node:crypto';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_ORDER_ID_LENGTH = 128;
const MAX_UINT256 = 2n ** 256n - 1n;
const ADDRESS = /^0x[\da-fA-F]{40}$/;
const UNSIGNED = /^\d+$/;
const DECISIONS = new Set(['approve', 'cancel']);

/** JSON that keeps bigints: they travel as {"$bigint": "123"}. Meta-transactions need this. */
export const json = {
  stringify: (value) =>
    JSON.stringify(value, (_, v) =>
      typeof v === 'bigint' ? { $bigint: v.toString() } : v
    ),
  parse: (text) =>
    JSON.parse(text, (_, v) =>
      v !== null &&
      typeof v === 'object' &&
      Object.keys(v).length === 1 &&
      typeof v.$bigint === 'string' &&
      UNSIGNED.test(v.$bigint)
        ? BigInt(v.$bigint)
        : v
    ),
};

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const sameSecret = (given, expected) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

function bearer(request) {
  const header = request.headers.authorization ?? '';
  const match = /^Bearer (\S+)$/.exec(header);
  if (!match) throw new HttpError(401, 'unauthorized', 'Bearer token required');
  return match[1];
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, 'body_too_large', 'Request body is too large');
    }
    chunks.push(chunk);
  }
  try {
    return json.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body must be JSON');
  }
}

/** Checks the agent's payment request; amount is a decimal string in the token's base units. */
export function parsePayment(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_payment', 'Body must be an object');
  }
  const { merchant, amount, orderId } = body;
  if (typeof merchant !== 'string' || !ADDRESS.test(merchant)) {
    throw new HttpError(400, 'invalid_merchant', 'merchant must be an address');
  }
  if (typeof amount !== 'string' || !UNSIGNED.test(amount)) {
    throw new HttpError(
      400,
      'invalid_amount',
      'amount must be a decimal string of base units'
    );
  }
  const value = BigInt(amount);
  if (value === 0n || value > MAX_UINT256) {
    throw new HttpError(400, 'invalid_amount', 'amount is out of range');
  }
  if (
    typeof orderId !== 'string' ||
    orderId.length === 0 ||
    orderId.length > MAX_ORDER_ID_LENGTH
  ) {
    throw new HttpError(
      400,
      'invalid_order_id',
      `orderId must be 1 to ${MAX_ORDER_ID_LENGTH} characters`
    );
  }
  return { merchant, amount: value, orderId };
}

function parseTxId(text) {
  if (!UNSIGNED.test(text)) {
    throw new HttpError(
      400,
      'invalid_tx_id',
      'Transaction id must be a number'
    );
  }
  return BigInt(text);
}

const OUTCOME_STATUS = { COMPLETED: 201, FAILED: 422, REVERTED: 422 };
const DECISION_STATUS = { ...OUTCOME_STATUS, CANCELLED: 200 };

/**
 * The request handler. `chain` performs the on-chain steps; `agentTokens` maps each agent's
 * bearer token to its name; `botToken` is the only token that may relay hold decisions;
 * `notify` tells the owner's Bot about a new hold.
 */
export function createWalletService({
  chain,
  agentTokens,
  botToken,
  notify,
  log = console.error,
}) {
  if (!(agentTokens instanceof Map) || agentTokens.size === 0) {
    throw new Error('At least one agent token is required');
  }
  if (typeof botToken !== 'string' || botToken.length === 0) {
    throw new Error('A bot token is required');
  }
  for (const token of agentTokens.keys()) {
    if (sameSecret(token, botToken)) {
      throw new Error('Agent and bot tokens must differ');
    }
  }

  const agentOf = (request) => {
    const token = bearer(request);
    for (const [candidate, name] of agentTokens) {
      if (sameSecret(token, candidate)) return name;
    }
    throw new HttpError(403, 'forbidden', 'Not an agent token');
  };
  const requireBot = (request) => {
    if (!sameSecret(bearer(request), botToken)) {
      throw new HttpError(403, 'forbidden', 'Not the bot token');
    }
  };

  async function pay(request) {
    const agent = agentOf(request);
    const payment = parsePayment(await readBody(request));
    const [budget, listed] = await Promise.all([
      chain.readBudget(),
      chain.isMerchant(payment.merchant),
    ]);
    const withinCaps =
      payment.amount <= budget.perPaymentCap &&
      payment.amount <= budget.remainingThisPeriod;
    // An unlisted merchant goes to pay whatever the amount, so the chain refuses it
    // (UnknownMerchant) instead of the owner being asked to approve it.
    if (withinCaps || !listed) {
      const outcome = await chain.pay(payment);
      return [
        OUTCOME_STATUS[outcome.status] ?? 500,
        { route: 'immediate', agent, ...outcome },
      ];
    }
    const hold = await chain.hold(payment);
    let notified = true;
    let notifyError;
    try {
      await notify({ agent, ...payment, ...hold });
    } catch (error) {
      notified = false;
      notifyError = error instanceof Error ? error.message : String(error);
      log('Hold notification failed', error);
    }
    return [202, { route: 'held', agent, ...hold, notified, notifyError }];
  }

  async function decide(request, txId, decision) {
    requireBot(request);
    const body = await readBody(request);
    const meta = body?.meta;
    const recorded = meta?.txRecord?.txId;
    if (recorded === undefined || BigInt(recorded) !== txId) {
      throw new HttpError(
        400,
        'meta_mismatch',
        'meta must be a signed decision for this transaction id'
      );
    }
    const outcome = await chain.decide(decision, meta);
    return [DECISION_STATUS[outcome.status] ?? 500, outcome];
  }

  async function route(request) {
    const [pathname] = request.url.split('?', 1);
    const parts = pathname.split('/').filter(Boolean);
    const { method } = request;
    if (method === 'GET' && pathname === '/balance') {
      agentOf(request);
      return [200, await chain.readBudget()];
    }
    if (method === 'GET' && pathname === '/receipts') {
      agentOf(request);
      return [200, { receipts: await chain.receipts() }];
    }
    if (method === 'POST' && pathname === '/payments') {
      return pay(request);
    }
    if (method === 'GET' && parts.length === 2 && parts[0] === 'payments') {
      agentOf(request);
      return [200, await chain.readHold(parseTxId(parts[1]))];
    }
    if (
      method === 'POST' &&
      parts.length === 3 &&
      parts[0] === 'holds' &&
      DECISIONS.has(parts[2])
    ) {
      return decide(request, parseTxId(parts[1]), parts[2]);
    }
    throw new HttpError(404, 'not_found', 'No such endpoint');
  }

  return async function handle(request, response) {
    let status;
    let body;
    try {
      [status, body] = await route(request);
    } catch (error) {
      if (error instanceof HttpError) {
        status = error.status;
        body = { error: error.code, message: error.message };
      } else {
        log('Wallet service error', error);
        status = 500;
        body = { error: 'internal', message: 'The request failed' };
      }
    }
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(json.stringify(body));
  };
}

const required = (env, name) => {
  const value = env[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
};

/**
 * Reads the service settings from the environment. Keys and tokens are read at start-up only;
 * the service never writes them anywhere.
 */
export function configFromEnv(env) {
  const address = (name) => {
    const value = required(env, name);
    if (!ADDRESS.test(value)) throw new Error(`${name} must be an address`);
    return value;
  };
  const key = (name) => {
    const value = required(env, name);
    if (!/^0x[\da-fA-F]{64}$/.test(value)) {
      throw new Error(`${name} must be a 32-byte hex private key`);
    }
    return value;
  };
  const number = (name, fallback) => {
    const value = env[name] ?? fallback;
    if (!UNSIGNED.test(String(value))) {
      throw new Error(`${name} must be a number`);
    }
    return Number(value);
  };
  const agentTokens = new Map(
    required(env, 'WALLET_AGENT_TOKENS')
      .split(',')
      .map((pair) => {
        const [name, token] = pair.split('=');
        if (!name || !token) {
          throw new Error('WALLET_AGENT_TOKENS must be name=token pairs');
        }
        return [token, name];
      })
  );
  return {
    rpcUrl: required(env, 'WALLET_RPC_URL'),
    chainId: number('WALLET_CHAIN_ID'),
    account: address('WALLET_ACCOUNT'),
    budget: address('WALLET_BUDGET'),
    token: address('WALLET_TOKEN'),
    fromBlock: BigInt(number('WALLET_FROM_BLOCK', 0)),
    relayKey: key('WALLET_RELAY_KEY'),
    agentKey: key('WALLET_AGENT_KEY'),
    agentTokens,
    botToken: required(env, 'WALLET_BOT_TOKEN'),
    port: number('WALLET_PORT', 8790),
  };
}
