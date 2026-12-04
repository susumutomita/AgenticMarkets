import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { verify } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const driver = fileURLToPath(new URL('./settle.mjs', import.meta.url));
const wrong = fileURLToPath(new URL('./wrong-delivery.json', import.meta.url));
const [binary, checksum, python = '/usr/bin/python3'] = process.argv.slice(2);
if (!binary || !checksum) throw new Error('Expected SIMULATOR and SHA256');

const claims = (result) => {
  const { receipt, verifierPublicKey } = result;
  assert(
    verify(
      null,
      Buffer.from(JSON.stringify(receipt.claims)),
      verifierPublicKey,
      Buffer.from(receipt.signature, 'base64')
    )
  );
  return receipt.claims.proof.verdict;
};
function run(base, args) {
  const result = spawnSync(process.execPath, [driver, ...base, ...args], {
    encoding: 'utf8',
    timeout: 70_000,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return JSON.parse(result.stdout);
}

const base = ['--simulator', binary, '--sha256', checksum, '--python', python];
const records = [];
for (const [state, score, balance, args] of [
  ['paid', 100, { buyer: 375, worker: 125, escrow: 0 }, []],
  ['refunded', 0, { buyer: 500, worker: 0, escrow: 0 }, ['--delivery', wrong]],
]) {
  const result = run(base, args);
  const v = claims(result);
  assert.equal(result.state, state);
  assert.deepEqual(result.balances, balance);
  assert.deepEqual(v, {
    before: 0,
    afterWrongSubnet: 0,
    afterSolution: score,
    cleanupVerified: true,
    accepted: state === 'paid',
  });
  records.push({ state, ...v, balance });
}
const blocked = run(
  ['--simulator', '/absent/simulator', '--sha256', checksum],
  ['--budget', '124']
);
assert.equal(blocked.state, 'blocked');
assert.equal(blocked.receipt, null);
assert.deepEqual(blocked.balances, { buyer: 500, worker: 0, escrow: 0 });
records.push({
  state: blocked.state,
  simulatorStarted: false,
  balance: blocked.balances,
});
process.stdout.write(`${JSON.stringify(records, null, 2)}\n`);
