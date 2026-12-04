import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runBrowserMarket } from './web/browser-market.mjs';

test('browser sandbox pays, refunds and blocks under the shared order policy', async () => {
  for (const [mode, budget, state, worker] of [
    ['accepted', 125, 'paid', 125],
    ['rejected', 150, 'refunded', 0],
    ['accepted', 124, 'blocked', 0],
  ]) {
    const result = await runBrowserMarket({ mode, budget });
    assert.equal(result.state, state);
    assert.deepEqual(result.balances, {
      buyer: 500 - worker,
      worker,
      escrow: 0,
    });
    if (state === 'blocked') {
      assert.deepEqual(
        result.events.map(({ kind }) => kind),
        ['order', 'blocked']
      );
      assert.equal(result.receipt, undefined);
      continue;
    }
    const { receipt, verifierPublicKey } = result;
    const key = await crypto.subtle.importKey(
      'spki',
      Buffer.from(verifierPublicKey, 'base64'),
      'Ed25519',
      false,
      ['verify']
    );
    const signature = Buffer.from(receipt.signature, 'base64');
    const verify = (claims) =>
      crypto.subtle.verify(
        'Ed25519',
        key,
        signature,
        Buffer.from(JSON.stringify(claims))
      );
    assert.equal(receipt.claims.passed, state === 'paid');
    assert.equal(await verify(receipt.claims), true);
    assert.equal(
      await verify({ ...receipt.claims, passed: !receipt.claims.passed }),
      false
    );
  }
});

test('the browser does not silently coerce invalid limits or modes', async () => {
  await assert.rejects(
    runBrowserMarket({ mode: 'accepted', budget: 0.5 }),
    RangeError
  );
  await assert.rejects(
    runBrowserMarket({ mode: 'invalid', budget: 150 }),
    RangeError
  );
});
