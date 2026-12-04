import {
  buyer,
  checkArtifact,
  initialBalance,
  scenarios,
  worker,
} from './work-policy.mjs';

const bytes = (value) => new TextEncoder().encode(JSON.stringify(value));
const base64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));

async function hash(value) {
  const digest = await crypto.subtle.digest('SHA-256', bytes(value));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

async function inspect(id, order, artifact) {
  const errors = checkArtifact(order, artifact);
  const { privateKey, publicKey } = await crypto.subtle.generateKey(
    'Ed25519',
    false,
    ['sign', 'verify']
  );
  const claims = {
    domain: 'proofdesk-browser-sandbox',
    jobId: id,
    orderHash: await hash(order),
    artifactHash: await hash(artifact),
    passed: errors.length === 0,
    errors,
  };
  const signature = await crypto.subtle.sign(
    'Ed25519',
    privateKey,
    bytes(claims)
  );
  if (
    !(await crypto.subtle.verify(
      'Ed25519',
      publicKey,
      signature,
      bytes(claims)
    ))
  ) {
    throw new Error('The browser receipt could not be verified.');
  }
  return {
    verifierPublicKey: base64(await crypto.subtle.exportKey('spki', publicKey)),
    receipt: { claims, signature: base64(signature) },
  };
}

export async function runBrowserMarket({ mode, budget }) {
  if (!scenarios.includes(mode)) throw new RangeError('Unknown scenario');
  if (!Number.isSafeInteger(budget) || budget < 0 || budget > initialBalance) {
    throw new RangeError('Enter a whole-number budget from 0 to 500.');
  }
  const id = crypto.randomUUID();
  const order = buyer(mode, budget);
  const { price, limit } = order;
  const events = [{ kind: 'order', price, limit }];
  if (price > limit) {
    events.push({ kind: 'blocked', reason: 'budget limit' });
    return {
      id,
      state: 'blocked',
      order,
      events,
      balances: { buyer: initialBalance, worker: 0, escrow: 0 },
    };
  }
  events.push({ kind: 'funded', amount: price });
  const artifact = worker(order, mode);
  const evidence = await inspect(id, order, artifact);
  const { artifactHash, passed, errors } = evidence.receipt.claims;
  const state = passed ? 'paid' : 'refunded';
  events.push(
    { kind: 'delivered', artifactHash },
    { kind: 'verified', passed, errors },
    { kind: state, amount: price }
  );
  return {
    id,
    state,
    order,
    artifact,
    ...evidence,
    events,
    balances: {
      buyer: passed ? initialBalance - price : initialBalance,
      worker: passed ? price : 0,
      escrow: 0,
    },
  };
}
