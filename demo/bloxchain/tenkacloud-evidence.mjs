import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { verify } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const settle = fileURLToPath(
  new URL('../tenkacloud/settle.mjs', import.meta.url)
);

// Trust the local verifier process, not a receipt or public key supplied by a worker.
export function inspectExercise({
  simulator,
  sha256,
  python,
  deliveryPath,
  budget,
}) {
  const args = [settle, '--simulator', simulator, '--sha256', sha256];
  for (const [name, value] of [
    ['--python', python],
    ['--delivery', deliveryPath],
    ['--budget', budget],
  ]) {
    if (value !== undefined) args.push(name, value);
  }
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    timeout: 70_000,
    maxBuffer: 32 * 1024,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  const { state, receipt, verifierPublicKey, artifact, balances } = JSON.parse(
    result.stdout
  );
  if (state === 'blocked') {
    assert.equal(receipt, null);
    assert.equal(balances.worker, 0);
    return { state };
  }
  assert.ok(
    verify(
      null,
      Buffer.from(JSON.stringify(receipt.claims)),
      verifierPublicKey,
      Buffer.from(receipt.signature, 'base64')
    ),
    'Invalid local verifier signature'
  );
  const { proof, passed } = receipt.claims;
  assert.match(proof.artifactSha256, /^[a-f0-9]{64}$/);
  assert.equal(proof.simulatorSha256, sha256);
  assert.equal(proof.verdict.cleanupVerified, true);
  if (state === 'refunded') {
    assert.equal(passed, false);
    assert.equal(balances.worker, 0);
    return { state, proof };
  }
  assert.equal(state, 'paid');
  assert.equal(passed, true);
  assert.equal(proof.verdict.afterSolution, 100);
  return {
    state: 'accepted',
    // The contract will commit the raw artifact SHA-256 used by the SDK verifier.
    artifactHash: proof.artifactSha256,
    credit: balances.worker,
    delivery: artifact,
    proof,
  };
}
