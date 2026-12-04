import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createVerifier, Market, runMarket, scenarios } from './market.mjs';

const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/interface.mjs', ['interface.mjs', 'text/javascript; charset=utf-8']],
]);

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function sameOriginJson(headers) {
  const type = headers['content-type']?.split(';')[0].trim();
  return (
    type === 'application/json' &&
    headers['sec-fetch-site'] !== 'cross-site' &&
    (!headers.origin || headers.origin === `http://${headers.host}`)
  );
}

async function handleRun(req, res) {
  if (!sameOriginJson(req.headers)) {
    json(res, 403, { error: 'Expected a same-origin JSON request' });
    return;
  }
  let body = '';
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    body += chunk;
    if (Buffer.byteLength(body) > 512) {
      req.resume();
      json(res, 413, { error: 'Request too large' });
      return;
    }
  }
  let command;
  try {
    command = JSON.parse(body);
  } catch {
    json(res, 400, { error: 'Invalid JSON' });
    return;
  }
  if (!scenarios.includes(command?.mode)) {
    json(res, 422, { error: 'Unknown scenario' });
    return;
  }
  const evaluator = createVerifier();
  const market = new Market(':memory:', evaluator.publicKey);
  try {
    json(res, 200, runMarket(market, evaluator, command.mode));
  } finally {
    market.close();
  }
}

async function route(req, res) {
  if (!/^(?:127[.]0[.]0[.]1|localhost):\d+$/.test(req.headers.host ?? '')) {
    json(res, 421, { error: 'Unexpected local host' });
    return;
  }
  if (req.method === 'POST' && req.url === '/api/run') {
    // Only fixed local demo scenarios are accepted.
    await handleRun(req, res);
    return;
  }
  const asset = staticFiles.get(req.url);
  if (req.method !== 'GET' || !asset) {
    json(res, 404, { error: 'Not found' });
    return;
  }
  const content = readFileSync(new URL(`./web/${asset[0]}`, import.meta.url));
  res.writeHead(200, {
    'content-type': asset[1],
    'x-content-type-options': 'nosniff',
    'content-security-policy':
      "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(content);
}

export function createDemo() {
  return createServer((req, res) => {
    route(req, res).catch((error) => {
      console.error('Demo request failed', error);
      if (res.headersSent) {
        res.destroy();
      } else {
        json(res, 500, {
          error: 'The demo failed before it could return a result',
        });
      }
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3180);
  createDemo().listen(port, '127.0.0.1', () => {
    process.stdout.write(`AgenticMarkets: http://127.0.0.1:${port}\n`);
  });
}
