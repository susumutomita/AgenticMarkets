import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const driver = fileURLToPath(new URL('./run-tenkacloud.mjs', import.meta.url));
const fixture = (file) =>
  fileURLToPath(new URL(`../tenkacloud/${file}`, import.meta.url));
const args = process.argv.slice(2);
function run(extra = []) {
  const child = spawnSync(process.execPath, [driver, ...args, ...extra], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.equal(child.status, 0, child.error?.message ?? child.stderr);
  return JSON.parse(child.stdout);
}

const paid = run();
const expected = createHash('sha256')
  .update(readFileSync(fixture('delivery.json')))
  .digest('hex');
assert.equal(paid.chainId, 31337);
assert.equal(paid.artifactHash, expected);
assert.equal(paid.proof.artifactSha256, expected);
assert.equal(paid.proof.verdict.afterSolution, 100);
assert.equal(paid.paid, 125);
assert.equal(paid.rejectedPayout, 0);
for (const id of [paid.allowed, paid.rejected])
  assert.match(id, /^0x[a-f0-9]{64}$/);
assert.notEqual(paid.allowed, paid.rejected);

// Port zero is rejected by the chain branch. These must exit before it.
const wrong = run([
  '--port',
  '0',
  '--delivery',
  fixture('wrong-delivery.json'),
]);
assert.equal(wrong.state, 'refunded');
assert.equal(wrong.proof.verdict.afterSolution, 0);
assert.equal(wrong.proof.verdict.cleanupVerified, true);
assert.deepEqual(run(['--port', '0', '--budget', '124']), { state: 'blocked' });
process.stdout.write(
  `${JSON.stringify({ paid, wrong, blocked: true }, null, 2)}\n`
);
