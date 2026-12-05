import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';
import {
  configFromEnv,
  createWalletService,
  json,
  parsePayment,
} from './wallet-service.mjs';

const MERCHANT = `0x${'a'.repeat(40)}`;
const AGENT_TOKEN = 'agent-secret';
const BOT_TOKEN = 'bot-secret';

/** A chain test double: records each call and answers with the given results. */
function fakeChain(overrides = {}) {
  const calls = [];
  const record =
    (name, answer) =>
    async (...args) => {
      calls.push([name, ...args]);
      return typeof answer === 'function' ? answer(...args) : answer;
    };
  const chain = {
    readBudget: record('readBudget', {
      balance: 1000n,
      perPaymentCap: 100n,
      periodCap: 150n,
      remainingThisPeriod: 150n,
      periodLength: 86_400n,
    }),
    isMerchant: record('isMerchant', true),
    pay: record('pay', { tx: '0xpay', txId: 1n, status: 'COMPLETED' }),
    hold: record('hold', {
      tx: '0xhold',
      txId: 2n,
      status: 'PENDING',
      releaseTime: 99n,
      requester: '0xrelay',
    }),
    readHold: record('readHold', (txId) => ({ txId, status: 'PENDING' })),
    decide: record('decide', { tx: '0xdecide', txId: 2n, status: 'COMPLETED' }),
    receipts: record('receipts', [{ merchant: MERCHANT, amount: 40n }]),
    ...overrides,
  };
  return { chain, calls };
}

async function serve(context, options = {}) {
  const { chain, calls } = fakeChain(options.chain);
  const notified = [];
  const logged = [];
  const handle = createWalletService({
    chain,
    agentTokens: new Map([[AGENT_TOKEN, 'openbot']]),
    botToken: BOT_TOKEN,
    notify:
      options.notify ??
      (async (hold) => {
        notified.push(hold);
      }),
    log: (...args) => logged.push(args),
  });
  const server = createServer(handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token = AGENT_TOKEN, body } = {}) => {
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : json.stringify(body),
    });
    return { status: response.status, body: json.parse(await response.text()) };
  };
  return { call, calls, notified, logged, base };
}

const payment = (amount, orderId = 'order-1') => ({
  merchant: MERCHANT,
  amount,
  orderId,
});

describe('ウォレットサービスの支払い', () => {
  it('上限内の支払いはエージェントの署名で即時に送り、201 で返す', async (t) => {
    const { call, calls } = await serve(t);
    const { status, body } = await call('POST', '/payments', {
      body: payment('40'),
    });
    assert.equal(status, 201);
    assert.equal(body.route, 'immediate');
    assert.equal(body.status, 'COMPLETED');
    assert.equal(body.agent, 'openbot');
    assert.deepEqual(
      calls.find(([name]) => name === 'pay'),
      ['pay', { merchant: MERCHANT, amount: 40n, orderId: 'order-1' }]
    );
  });

  it('チェインが拒否した支払いは 422 とエラー名で返し、成功に見せない', async (t) => {
    const { call } = await serve(t, {
      chain: {
        pay: async () => ({
          tx: '0x1',
          txId: 3n,
          status: 'FAILED',
          error: 'UnknownMerchant',
        }),
      },
    });
    const { status, body } = await call('POST', '/payments', {
      body: payment('5'),
    });
    assert.equal(status, 422);
    assert.equal(body.status, 'FAILED');
    assert.equal(body.error, 'UnknownMerchant');
  });

  it('チェインが想定外の状態を返したら 500 にする', async (t) => {
    const { call } = await serve(t, {
      chain: { pay: async () => ({ txId: 4n, status: 'PENDING' }) },
    });
    assert.equal(
      (await call('POST', '/payments', { body: payment('5') })).status,
      500
    );
  });

  it('1 回の上限を超える支払いは保留にし、Bot に知らせて 202 で返す', async (t) => {
    const { call, calls, notified } = await serve(t);
    const { status, body } = await call('POST', '/payments', {
      body: payment('101'),
    });
    assert.equal(status, 202);
    assert.equal(body.route, 'held');
    assert.equal(body.txId, 2n);
    assert.equal(body.notified, true);
    assert.ok(!calls.some(([name]) => name === 'pay'));
    assert.equal(notified.length, 1);
    assert.equal(notified[0].amount, 101n);
    assert.equal(notified[0].txId, 2n);
  });

  it('未登録の店への支払いは金額にかかわらず pay に回し、保留も通知もしない', async (t) => {
    const { call, calls, notified } = await serve(t, {
      chain: {
        isMerchant: async () => false,
        pay: async () => ({
          txId: 5n,
          status: 'FAILED',
          error: 'UnknownMerchant',
        }),
      },
    });
    const { status, body } = await call('POST', '/payments', {
      body: payment('500'),
    });
    assert.equal(status, 422);
    assert.equal(body.route, 'immediate');
    assert.equal(body.error, 'UnknownMerchant');
    assert.ok(!calls.some(([name]) => name === 'hold'));
    assert.equal(notified.length, 0);
  });

  it('期間の残りを超える支払いも保留にする', async (t) => {
    const { call, calls } = await serve(t, {
      chain: {
        readBudget: async () => ({
          perPaymentCap: 100n,
          remainingThisPeriod: 30n,
        }),
      },
    });
    const { status } = await call('POST', '/payments', { body: payment('31') });
    assert.equal(status, 202);
    assert.ok(calls.some(([name]) => name === 'hold'));
  });

  it('Bot への通知に失敗しても保留は残り、notified false と理由を返す', async (t) => {
    const { call, logged } = await serve(t, {
      notify: async () => {
        throw new Error('bot offline');
      },
    });
    const { status, body } = await call('POST', '/payments', {
      body: payment('500'),
    });
    assert.equal(status, 202);
    assert.equal(body.notified, false);
    assert.equal(body.notifyError, 'bot offline');
    assert.equal(logged.length, 1);
  });

  it('Error 以外が投げられた通知の失敗も文字列で返す', async (t) => {
    const { call } = await serve(t, {
      notify: async () => {
        throw 'plain failure';
      },
    });
    const { body } = await call('POST', '/payments', { body: payment('500') });
    assert.equal(body.notifyError, 'plain failure');
  });

  it('不正な入力は 400 で返し、チェインを呼ばない', async (t) => {
    const { call, calls } = await serve(t);
    const cases = [
      [[], 'invalid_payment'],
      [null, 'invalid_payment'],
      [{ ...payment('1'), merchant: '0x1234' }, 'invalid_merchant'],
      [{ ...payment('1'), merchant: 5 }, 'invalid_merchant'],
      [payment('0'), 'invalid_amount'],
      [payment('1.5'), 'invalid_amount'],
      [{ ...payment('1'), amount: 1 }, 'invalid_amount'],
      [payment((2n ** 256n).toString()), 'invalid_amount'],
      [payment('1', ''), 'invalid_order_id'],
      [payment('1', 'x'.repeat(129)), 'invalid_order_id'],
      [{ merchant: MERCHANT, amount: '1' }, 'invalid_order_id'],
    ];
    for (const [body, code] of cases) {
      const response = await call('POST', '/payments', { body });
      assert.equal(response.status, 400, code);
      assert.equal(response.body.error, code);
    }
    assert.equal(calls.length, 0);
  });

  it('JSON でない本文は 400、大きすぎる本文は 413 で返す', async (t) => {
    const { base } = await serve(t);
    const post = (body) =>
      fetch(`${base}/payments`, {
        method: 'POST',
        headers: { authorization: `Bearer ${AGENT_TOKEN}` },
        body,
      });
    const broken = await post('{not json');
    assert.equal(broken.status, 400);
    assert.equal((await broken.json()).error, 'invalid_json');
    const large = await post('x'.repeat(17 * 1024));
    assert.equal(large.status, 413);
    assert.equal((await large.json()).error, 'body_too_large');
  });
});

describe('ウォレットサービスの認証', () => {
  it('トークンがなければ 401、知らないトークンや Bot のトークンなら 403 で返す', async (t) => {
    const { call, calls } = await serve(t);
    assert.equal((await call('GET', '/balance', { token: null })).status, 401);
    assert.equal(
      (await call('GET', '/balance', { token: 'wrong' })).status,
      403
    );
    assert.equal(
      (await call('GET', '/balance', { token: BOT_TOKEN })).status,
      403
    );
    assert.equal(
      (
        await call('POST', '/payments', {
          token: BOT_TOKEN,
          body: payment('1'),
        })
      ).status,
      403
    );
    assert.equal(calls.length, 0);
  });

  it('保留の承認と取消は Bot のトークンでだけ中継する', async (t) => {
    const { call, calls } = await serve(t);
    const meta = { txRecord: { txId: 2n }, signature: '0xsig' };
    const byAgent = await call('POST', '/holds/2/approve', { body: { meta } });
    assert.equal(byAgent.status, 403);
    const approved = await call('POST', '/holds/2/approve', {
      token: BOT_TOKEN,
      body: { meta },
    });
    assert.equal(approved.status, 201);
    assert.deepEqual(calls.at(-1), ['decide', 'approve', meta]);
  });

  it('口座が拒否する決定は送らず、422 とエラー名で返す', async (t) => {
    const { call } = await serve(t, {
      chain: {
        decide: async () => ({
          status: 'REVERTED',
          error: 'SignerNotAuthorized',
        }),
      },
    });
    const response = await call('POST', '/holds/2/approve', {
      token: BOT_TOKEN,
      body: { meta: { txRecord: { txId: 2n } } },
    });
    assert.equal(response.status, 422);
    assert.equal(response.body.error, 'SignerNotAuthorized');
  });

  it('取消の結果は CANCELLED のまま 200 で返す', async (t) => {
    const { call } = await serve(t, {
      chain: { decide: async () => ({ txId: 2n, status: 'CANCELLED' }) },
    });
    const response = await call('POST', '/holds/2/cancel', {
      token: BOT_TOKEN,
      body: { meta: { txRecord: { txId: 2n } } },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.status, 'CANCELLED');
  });

  it('決定の結果が想定外の状態なら 500 にする', async (t) => {
    const { call } = await serve(t, {
      chain: { decide: async () => ({ txId: 2n, status: 'PENDING' }) },
    });
    const response = await call('POST', '/holds/2/approve', {
      token: BOT_TOKEN,
      body: { meta: { txRecord: { txId: 2n } } },
    });
    assert.equal(response.status, 500);
  });

  it('署名済みの決定の取引 ID がパスと違えば、中継せずに 400 で返す', async (t) => {
    const { call, calls } = await serve(t);
    for (const body of [
      { meta: { txRecord: { txId: 3n } } },
      { meta: {} },
      {},
    ]) {
      const response = await call('POST', '/holds/2/approve', {
        token: BOT_TOKEN,
        body,
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, 'meta_mismatch');
    }
    assert.equal(calls.length, 0);
  });
});

describe('ウォレットサービスの読み取り', () => {
  it('残高、レシート、支払いの状態を返す', async (t) => {
    const { call } = await serve(t);
    const balance = await call('GET', '/balance');
    assert.equal(balance.status, 200);
    assert.equal(balance.body.perPaymentCap, 100n);
    const receipts = await call('GET', '/receipts');
    assert.equal(receipts.body.receipts[0].amount, 40n);
    const hold = await call('GET', '/payments/7');
    assert.deepEqual(hold.body, { txId: 7n, status: 'PENDING' });
  });

  it('数値でない取引 ID は 400、知らない経路は 404 で返す', async (t) => {
    const { call } = await serve(t);
    assert.equal((await call('GET', '/payments/abc')).status, 400);
    assert.equal((await call('GET', '/nowhere')).status, 404);
    assert.equal((await call('DELETE', '/payments')).status, 404);
    assert.equal(
      (await call('POST', '/holds/2/destroy', { token: BOT_TOKEN })).status,
      404
    );
  });

  it('チェインの想定外の失敗は 500 にし、中身を返さない', async (t) => {
    const { call, logged } = await serve(t, {
      chain: {
        readBudget: async () => {
          throw new Error('rpc down: secret detail');
        },
      },
    });
    const response = await call('GET', '/balance');
    assert.equal(response.status, 500);
    assert.equal(response.body.error, 'internal');
    assert.doesNotMatch(JSON.stringify(response.body), /secret detail/);
    assert.equal(logged.length, 1);
  });
});

describe('ウォレットサービスの作成と設定', () => {
  const chain = fakeChain().chain;
  it('エージェントのトークン、Bot のトークン、両者の違いを求める', () => {
    const make = (agentTokens, botToken) => () =>
      createWalletService({
        chain,
        agentTokens,
        botToken,
        notify: async () => undefined,
      });
    assert.throws(make(new Map(), BOT_TOKEN), /agent token/);
    assert.throws(make({}, BOT_TOKEN), /agent token/);
    assert.throws(make(new Map([['a', 'x']]), ''), /bot token/);
    assert.throws(make(new Map([[BOT_TOKEN, 'x']]), BOT_TOKEN), /must differ/);
  });

  const env = {
    WALLET_RPC_URL: 'http://127.0.0.1:8545',
    WALLET_CHAIN_ID: '31337',
    WALLET_ACCOUNT: MERCHANT,
    WALLET_BUDGET: MERCHANT,
    WALLET_TOKEN: MERCHANT,
    WALLET_RELAY_KEY: `0x${'1'.repeat(64)}`,
    WALLET_AGENT_KEY: `0x${'2'.repeat(64)}`,
    WALLET_AGENT_TOKENS: 'openbot=t1,second=t2',
    WALLET_BOT_TOKEN: 'b1',
  };

  it('環境変数から設定を読み、既定のポートと開始ブロックを補う', () => {
    const config = configFromEnv(env);
    assert.equal(config.chainId, 31337);
    assert.equal(config.port, 8790);
    assert.equal(config.fromBlock, 0n);
    assert.deepEqual(
      [...config.agentTokens],
      [
        ['t1', 'openbot'],
        ['t2', 'second'],
      ]
    );
    assert.equal(
      configFromEnv({ ...env, WALLET_PORT: '9000', WALLET_FROM_BLOCK: '12' })
        .fromBlock,
      12n
    );
  });

  it('足りない値や形の違う値は、名前を挙げて止める', () => {
    const without = (source) =>
      Object.fromEntries(
        Object.entries(source).filter(([name]) => name !== 'WALLET_RPC_URL')
      );
    assert.throws(
      () => configFromEnv(without(env)),
      /WALLET_RPC_URL is required/
    );
    assert.throws(
      () => configFromEnv({ ...env, WALLET_ACCOUNT: '0x12' }),
      /WALLET_ACCOUNT must be an address/
    );
    assert.throws(
      () => configFromEnv({ ...env, WALLET_RELAY_KEY: '0x12' }),
      /WALLET_RELAY_KEY must be a 32-byte hex private key/
    );
    assert.throws(
      () => configFromEnv({ ...env, WALLET_CHAIN_ID: 'x' }),
      /WALLET_CHAIN_ID must be a number/
    );
    assert.throws(
      () => configFromEnv({ ...env, WALLET_AGENT_TOKENS: 'openbot' }),
      /name=token pairs/
    );
  });
});

describe('bigint を保つ JSON', () => {
  it('bigint を往復でき、似た形のほかの値はそのまま残す', () => {
    const value = { a: 1n, b: [2n], c: { $bigint: 'x' }, d: null, e: 'text' };
    const back = json.parse(json.stringify(value));
    assert.equal(back.a, 1n);
    assert.equal(back.b[0], 2n);
    assert.deepEqual(back.c, { $bigint: 'x' });
    assert.equal(back.d, null);
    assert.equal(back.e, 'text');
  });

  it('parsePayment は金額を bigint にして返す', () => {
    assert.deepEqual(parsePayment(payment('7')), {
      merchant: MERCHANT,
      amount: 7n,
      orderId: 'order-1',
    });
  });
});
