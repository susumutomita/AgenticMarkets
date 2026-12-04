import {
  createHash,
  generateKeyPairSync,
  randomUUID,
  sign,
  verify,
} from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const initialBalance = 500;
export const scenarios = Object.freeze(['accepted', 'rejected', 'over-budget']);
const policy = Object.freeze({
  contact: 'ops@example.test',
  name: 'Weekly report',
  timezone: 'UTC',
});
const requestedPrice = 125;
const encode = (value) => JSON.stringify(value);
export const digest = (value) =>
  createHash('sha256').update(encode(value)).digest('hex');

function buyer(mode, budget) {
  return {
    task: 'Prepare the weekly report configuration for the operations team.',
    price: requestedPrice,
    limit: budget ?? (mode === 'over-budget' ? 100 : 150),
    requirements: policy,
  };
}

function worker(order, mode) {
  // The worker can propose an artifact; it cannot set its own acceptance status.
  return {
    contact: order.requirements.contact,
    name: order.requirements.name,
    timezone: mode === 'rejected' ? 'PST' : order.requirements.timezone,
  };
}

export function prepareDemoWork(mode) {
  if (!scenarios.includes(mode)) throw new RangeError('Unknown scenario');
  const order = buyer(mode);
  return { order, artifact: worker(order, mode) };
}

export function createVerifier() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey,
    inspect(domain, jobId, order, artifact) {
      const errors = Object.entries(order.requirements)
        .filter(([key, value]) => artifact[key] !== value)
        .map(([key, value]) => `${key} must be ${value}`);
      if (
        Object.keys(artifact).length !== Object.keys(order.requirements).length
      ) {
        errors.push('Unexpected fields in the artifact');
      }
      const claims = {
        domain,
        jobId,
        orderHash: digest(order),
        artifactHash: digest(artifact),
        passed: errors.length === 0,
        errors,
      };
      return {
        claims,
        signature: sign(null, Buffer.from(encode(claims)), privateKey).toString(
          'base64'
        ),
      };
    },
  };
}

export class Market {
  constructor(filename, publicKey) {
    this.db = new DatabaseSync(filename);
    this.publicKey = publicKey;
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS market_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1), domain TEXT NOT NULL,
        buyer INTEGER NOT NULL CHECK (buyer >= 0), worker INTEGER NOT NULL CHECK (worker >= 0)
      );
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, spec TEXT NOT NULL, artifact TEXT, receipt TEXT,
        state TEXT NOT NULL CHECK (state IN ('funded','blocked','paid','refunded')),
        escrow INTEGER NOT NULL CHECK (escrow >= 0)
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs(id),
        kind TEXT NOT NULL, details TEXT NOT NULL
      );
    `);
    this.db
      .prepare('INSERT OR IGNORE INTO market_state VALUES (1, ?, ?, 0)')
      .run(randomUUID(), initialBalance);
  }

  get domain() {
    return this.db
      .prepare('SELECT domain FROM market_state WHERE singleton=1')
      .get().domain;
  }

  transaction(run) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  record(id, kind, details = {}) {
    this.db
      .prepare('INSERT INTO events(job,kind,details) VALUES (?, ?, ?)')
      .run(id, kind, encode(details));
  }

  open(order) {
    if (
      !Number.isSafeInteger(order.price) ||
      order.price < 1 ||
      !Number.isSafeInteger(order.limit) ||
      order.limit < 0
    )
      throw new TypeError('Invalid budget');
    return this.transaction(() => {
      const id = randomUUID();
      const balance = this.db
        .prepare('SELECT buyer FROM market_state WHERE singleton=1')
        .get().buyer;
      let reason = null;
      if (order.price > order.limit) {
        reason = 'budget limit';
      } else if (order.price > balance) {
        reason = 'insufficient credits';
      }
      this.db
        .prepare('INSERT INTO jobs(id,spec,state,escrow) VALUES (?, ?, ?, ?)')
        .run(
          id,
          encode(order),
          reason ? 'blocked' : 'funded',
          reason ? 0 : order.price
        );
      this.record(id, 'order', { limit: order.limit, price: order.price });
      if (reason) {
        this.record(id, 'blocked', { reason });
      } else {
        this.db
          .prepare('UPDATE market_state SET buyer=buyer-? WHERE singleton=1')
          .run(order.price);
        this.record(id, 'funded', { amount: order.price });
      }
      return id;
    });
  }

  deliver(id, artifact) {
    return this.transaction(() => {
      const changed = this.db
        .prepare(
          "UPDATE jobs SET artifact=? WHERE id=? AND state='funded' AND artifact IS NULL"
        )
        .run(encode(artifact), id);
      if (changed.changes !== 1) throw new Error('Job not awaiting a delivery');
      this.record(id, 'delivered', { artifactHash: digest(artifact) });
    });
  }

  settle(id, receipt) {
    return this.transaction(() => {
      const { claims, signature } = receipt;
      if (
        !verify(
          null,
          Buffer.from(encode(claims)),
          this.publicKey,
          Buffer.from(signature, 'base64')
        )
      ) {
        throw new Error('Receipt signature invalid');
      }
      const job = this.status(id);
      if (job?.state !== 'funded' || !job.artifact)
        throw new Error('Job not awaiting settlement');
      if (
        claims.jobId !== id ||
        claims.domain !== this.domain ||
        claims.orderHash !== digest(job.order) ||
        claims.artifactHash !== digest(job.artifact) ||
        typeof claims.passed !== 'boolean'
      )
        throw new Error('Receipt does not match the job');
      const state = claims.passed ? 'paid' : 'refunded';
      this.db
        .prepare('UPDATE jobs SET state=?, receipt=?, escrow=0 WHERE id=?')
        .run(state, encode(receipt), id);
      if (claims.passed) {
        this.db
          .prepare('UPDATE market_state SET worker=worker+? WHERE singleton=1')
          .run(job.escrow);
      } else {
        this.db
          .prepare('UPDATE market_state SET buyer=buyer+? WHERE singleton=1')
          .run(job.escrow);
      }
      this.record(id, 'verified', {
        passed: claims.passed,
        errors: claims.errors,
      });
      this.record(id, state, { amount: job.escrow });
    });
  }

  status(id) {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    if (!row) return undefined;
    return {
      id,
      state: row.state,
      escrow: row.escrow,
      order: JSON.parse(row.spec),
      artifact: row.artifact ? JSON.parse(row.artifact) : null,
      receipt: row.receipt ? JSON.parse(row.receipt) : null,
      events: this.db
        .prepare('SELECT kind,details FROM events WHERE job=? ORDER BY id')
        .all(id)
        .map(({ kind, details }) => ({ kind, ...JSON.parse(details) })),
    };
  }

  balances() {
    const { buyer: buyerBalance, worker: workerBalance } = this.db
      .prepare('SELECT buyer,worker FROM market_state WHERE singleton=1')
      .get();
    const { escrow } = this.db
      .prepare('SELECT coalesce(sum(escrow), 0) AS escrow FROM jobs')
      .get();
    return { buyer: buyerBalance, worker: workerBalance, escrow };
  }

  close() {
    this.db.close();
  }
}

export function runMarket(market, evaluator, mode, budget) {
  if (!scenarios.includes(mode)) throw new RangeError('Unknown scenario');
  const order = buyer(mode, budget);
  const id = market.open(order);
  const opened = market.status(id);
  if (opened.state === 'funded') {
    const artifact = worker(order, mode);
    market.deliver(id, artifact);
    market.settle(id, evaluator.inspect(market.domain, id, order, artifact));
  }
  return {
    ...market.status(id),
    balances: market.balances(),
    verifierPublicKey: evaluator.publicKey.export({
      type: 'spki',
      format: 'pem',
    }),
  };
}
