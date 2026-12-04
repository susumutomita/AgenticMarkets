import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { digest, Market } from '../market.mjs';

const sha = (value) => createHash('sha256').update(value).digest('hex');

function boundedJson(path) {
  if (!path.endsWith('.json')) throw new Error('Use an exercise JSON file');
  const fd = openSync(path, 'r');
  try {
    if (!fstatSync(fd).isFile())
      throw new Error('Expected a regular JSON file');
    const data = Buffer.alloc(4097);
    const length = readSync(fd, data, 0, data.length, 0);
    if (length > 4096) throw new Error('Exercise JSON exceeds 4 KiB');
    const bytes = data.subarray(0, length);
    return { json: JSON.parse(bytes), hash: sha(bytes) };
  } finally {
    closeSync(fd);
  }
}

function review(options, orderPath, order, artifact) {
  const result = spawnSync(
    normalize(options.python),
    [
      '-B',
      fileURLToPath(new URL('./review.py', import.meta.url)),
      '--simulator',
      options.simulator,
      '--sha256',
      options.sha256,
      '--order',
      orderPath,
      '--delivery',
      options.delivery,
      '--wrong-first',
    ],
    { encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 }
  );
  if (result.error) throw result.error;
  // A verifier or infrastructure error is neither PASS nor FAIL evidence.
  if (![0, 1].includes(result.status) || !result.stdout) {
    throw new Error(
      'Simulator verification could not finish. No payment was made.'
    );
  }
  const proof = JSON.parse(result.stdout);
  if (
    proof.orderSha256 !== order.hash ||
    proof.artifactSha256 !== artifact.hash ||
    proof.simulatorSha256 !== options.sha256 ||
    proof.verdict?.before !== 0 ||
    proof.verdict?.afterWrongSubnet !== 0 ||
    proof.verdict?.cleanupVerified !== true ||
    proof.verdict?.afterSolution !== (result.status === 0 ? 100 : 0) ||
    proof.verdict?.accepted !== (result.status === 0)
  ) {
    throw new Error(
      'Evidence does not match this delivery. No payment was made.'
    );
  }
  return proof;
}

const { values: options } = parseArgs({
  options: {
    simulator: { type: 'string' },
    python: { type: 'string', default: '/usr/bin/python3' },
    sha256: { type: 'string' },
    delivery: {
      type: 'string',
      default: fileURLToPath(new URL('./delivery.json', import.meta.url)),
    },
    budget: { type: 'string', default: '150' },
  },
});
if (!options.simulator || !/^[a-f0-9]{64}$/.test(options.sha256 ?? '')) {
  throw new Error('Provide --simulator PATH --sha256 DIGEST');
}
if (
  !/^(0|[1-9]\d{0,2})$/.test(options.budget) ||
  Number(options.budget) > 500
) {
  throw new Error('Enter a whole-number budget from 0 to 500');
}

if (!isAbsolute(options.python)) {
  throw new Error('Provide an absolute path to a trusted Python interpreter');
}

const orderPath = fileURLToPath(new URL('./work-order.json', import.meta.url));
const terms = boundedJson(orderPath);
const order = {
  task: 'Deliver a playable private-subnet challenge.',
  price: terms.json.quote,
  limit: Number(options.budget),
  workOrderSha256: terms.hash,
};

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const market = new Market(':memory:', publicKey);
try {
  const jobId = market.open(order);
  if (market.status(jobId).state === 'funded') {
    const artifact = boundedJson(options.delivery);
    market.deliver(jobId, artifact.json);
    const proof = review(options, orderPath, terms, artifact);
    const claims = {
      domain: market.domain,
      jobId,
      orderHash: digest(order),
      artifactHash: digest(artifact.json),
      passed: proof.verdict.accepted,
      errors: proof.verdict.accepted
        ? []
        : ['The reference delivery did not solve the buyer’s exercise'],
      proof,
    };
    market.settle(jobId, {
      claims,
      signature: sign(
        null,
        Buffer.from(JSON.stringify(claims)),
        privateKey
      ).toString('base64'),
    });
  }
  process.stdout.write(
    `${JSON.stringify(
      {
        ...market.status(jobId),
        balances: market.balances(),
        verifierPublicKey: publicKey.export({ type: 'spki', format: 'pem' }),
      },
      null,
      2
    )}\n`
  );
} finally {
  market.close();
}
