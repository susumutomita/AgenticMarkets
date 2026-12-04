import assert from 'node:assert/strict';
import { verify } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createVerifier, Market, runMarket } from './market.mjs';
import { createDemo } from './server.mjs';

const order = {
  task: 'Report',
  price: 125,
  limit: 150,
  requirements: { timezone: 'UTC' },
};
const artifact = { timezone: 'UTC' };

function fixture(context, filename = ':memory:') {
  const checker = createVerifier();
  const market = new Market(filename, checker.publicKey);
  context.after(() => market.close());
  return { market, checker };
}

describe('独立した検収とデモ残高', () => {
  it('合格した納品にのみ支払う', (context) => {
    const { market, checker } = fixture(context);
    const result = runMarket(market, checker, 'accepted');
    assert.equal(result.state, 'paid');
    assert.equal(
      verify(
        null,
        Buffer.from(JSON.stringify(result.receipt.claims)),
        result.verifierPublicKey,
        Buffer.from(result.receipt.signature, 'base64')
      ),
      true
    );
    assert.deepEqual(result.balances, { buyer: 375, worker: 125, escrow: 0 });
    assert.deepEqual(
      result.events.map((event) => event.kind),
      ['order', 'funded', 'delivered', 'verified', 'paid']
    );
  });

  it('不合格なら検収理由を保存して買い手に戻す', (context) => {
    const { market, checker } = fixture(context);
    const result = runMarket(market, checker, 'rejected');
    assert.equal(result.state, 'refunded');
    assert.deepEqual(result.receipt.claims.errors, ['timezone must be UTC']);
    assert.deepEqual(result.balances, { buyer: 500, worker: 0, escrow: 0 });
  });

  it('予算超過なら仕事を始めず残高も動かさない', (context) => {
    const { market, checker } = fixture(context);
    const result = runMarket(market, checker, 'over-budget');
    assert.equal(result.state, 'blocked');
    assert.equal(result.artifact, null);
    assert.deepEqual(
      result.events.map((event) => event.kind),
      ['order', 'blocked']
    );
    assert.deepEqual(result.balances, { buyer: 500, worker: 0, escrow: 0 });
  });

  it('改ざんや別案件の署名付き受領証を拒否し残高を維持する', (context) => {
    const { market, checker } = fixture(context);
    const one = market.open(order);
    const two = market.open(order);
    market.deliver(one, artifact);
    market.deliver(two, artifact);
    const receipt = checker.inspect(market.domain, one, order, artifact);
    assert.throws(() => market.settle(two, receipt), /does not match/);
    assert.throws(
      () =>
        market.settle(one, {
          ...receipt,
          claims: { ...receipt.claims, passed: false },
        }),
      /signature invalid/
    );
    const receiptForOtherArtifact = checker.inspect(market.domain, one, order, {
      timezone: 'PST',
    });
    assert.throws(
      () => market.settle(one, receiptForOtherArtifact),
      /does not match/
    );
    assert.deepEqual(market.balances(), { buyer: 250, worker: 0, escrow: 250 });
    market.settle(one, receipt);
    assert.throws(() => market.settle(one, receipt), /not awaiting settlement/);
    assert.deepEqual(market.balances(), {
      buyer: 250,
      worker: 125,
      escrow: 125,
    });
  });

  it('ファイルを開き直しても支払済みの結果は消えない', (context) => {
    const directory = mkdtempSync(join(tmpdir(), 'agentic-proof-'));
    context.after(() => rmSync(directory, { recursive: true, force: true }));
    const filename = join(directory, 'ledger.sqlite');
    const checker = createVerifier();
    const initial = new Market(filename, checker.publicKey);
    const result = runMarket(initial, checker, 'accepted');
    initial.close();
    const replayed = new Market(filename, checker.publicKey);
    context.after(() => replayed.close());
    assert.equal(replayed.status(result.id).state, 'paid');
    assert.deepEqual(replayed.balances(), result.balances);
    assert.throws(
      () => replayed.settle(result.id, result.receipt),
      /not awaiting settlement/
    );
  });
});

describe('ブラウザー向けHTTP導線', () => {
  it('初期画面、画面から使う3操作、無効入力を同じサーバーで確認する', async (context) => {
    const server = createDemo().listen(0, '127.0.0.1');
    context.after(() => server.close());
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await fetch(origin);
    assert.match(await page.text(), /Verify &amp; settle/);
    assert.equal((await fetch(`${origin}/interface.mjs`)).status, 200);
    async function post(mode, headers = {}) {
      return fetch(`${origin}/api/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ mode }),
      });
    }
    for (const [mode, state] of [
      ['accepted', 'paid'],
      ['rejected', 'refunded'],
      ['over-budget', 'blocked'],
    ]) {
      const res = await post(mode);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).state, state);
    }
    for (const [budget, expected] of [
      [100, 'blocked'],
      [125, 'paid'],
      [501, 'invalid'],
    ]) {
      const response = await fetch(`${origin}/api/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'accepted', budget }),
      });
      if (expected === 'invalid') {
        assert.equal(response.status, 422);
      } else {
        assert.equal((await response.json()).state, expected);
      }
    }
    assert.equal((await post('unknown')).status, 422);
    assert.equal(
      (await post('accepted', { origin: 'https://external.example' })).status,
      403
    );
  });
});
