// The approval Bot as a local web page, started together with the wallet service, for the demo
// with a real agent (Plan.md tasks 5 and 7). The agent gets only the wallet service URL and an API
// token. A held payment appears on the page; the person presses Approve or Cancel, the page signs
// the decision with the approver key and the wallet service relays it.
// Usage: node demo/bloxchain/approval-bot.mjs, with BUDGET_RELAY_KEY, BUDGET_AGENT_KEY and
// BUDGET_APPROVER_KEY set, on the account in demo/bloxchain/deployments/base-sepolia.json.
// The three keys live in this one process: fine for throwaway testnet keys, not for real funds.
// Only the person who opens the printed URL (with its one-time `k`) can decide: the agent can
// reach 127.0.0.1 too, so the page needs its own secret, not just the loopback address.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createPublicClient, formatUnits, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { budgetContext, signHoldDecision } from './budget.mjs';
import { officialTestnet } from './testnet-config.mjs';
import { startWalletServer } from './wallet-server.mjs';
import { json } from './wallet-service.mjs';

const SERVICE_PORT = 8787;
const BOT_PORT = 8788;
const RPC = 'https://sepolia.base.org';

const html = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
  );
const dusd = (value) => formatUnits(BigInt(value), 6);

function page(record, holds, uiToken) {
  const rows = holds
    .map((hold) => {
      const href = hold.tx ? html(record.explorer + '/tx/' + hold.tx) : '';
      const link = hold.tx
        ? `<a href="${href}">${html(hold.tx.slice(0, 12))}…</a>`
        : '';
      const buttons =
        hold.state === 'waiting'
          ? `<form method="post" action="/decide"><input type="hidden" name="k" value="${html(uiToken)}"><input type="hidden" name="txId" value="${html(hold.txId)}"><button name="decision" value="approve" class="ok">Approve</button> <button name="decision" value="cancel" class="no">Cancel</button></form>`
          : `<b>${html(hold.state)}</b> ${link}`;
      return `<tr><td>#${html(hold.txId)}</td><td><b>${html(dusd(hold.amount))} DUSD</b></td><td class="mono">${html(hold.merchant)}</td><td>${html(hold.orderId)}</td><td>${buttons}</td></tr>`;
    })
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>Approval Bot</title><style>
body{margin:0;background:#0f172a;color:#e2e8f0;font:17px/1.5 -apple-system,Arial,sans-serif}main{max-width:1000px;margin:0 auto;padding:28px}
h1{color:#fff;margin:0 0 4px}.sub{color:#93c5fd;margin-bottom:20px}table{width:100%;border-collapse:collapse}
th{text-align:left;color:#93c5fd;border-bottom:1px solid #1e3a8a;padding:8px}td{padding:10px 8px;border-bottom:1px solid #1e293b}
.mono{font-family:Menlo,monospace;font-size:13px}button{font-size:16px;border:0;border-radius:8px;padding:8px 16px;color:#fff;cursor:pointer}
.ok{background:#16a34a}.no{background:#b91c1c}a{color:#93c5fd}.empty{color:#64748b}</style></head><body><main>
<h1>Approval Bot</h1><div class="sub">Payments over the agent's caps wait on chain until you decide. The approver key can only approve or cancel.</div>
<table><thead><tr><th>Hold</th><th>Amount</th><th>Merchant</th><th>Order</th><th>Decision</th></tr></thead><tbody>
${rows || '<tr><td colspan="5" class="empty">No held payment yet.</td></tr>'}</tbody></table></main></body></html>`;
}

const same = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
};
const cookieToken = (request) =>
  /(?:^|;\s*)approval=([0-9a-f]+)/.exec(request.headers.cookie ?? '')?.[1];

async function readForm(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  return Object.fromEntries(new URLSearchParams(body));
}

export async function startApprovalBot(env) {
  const record = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL('./deployments/base-sepolia.json', import.meta.url)
      ),
      'utf8'
    )
  );
  const network = officialTestnet('base-sepolia');
  const agentToken = randomBytes(24).toString('hex');
  const botToken = randomBytes(24).toString('hex');
  const uiToken = randomBytes(32).toString('hex');
  const origin = `http://127.0.0.1:${BOT_PORT}`;
  const holds = [];
  const service = await startWalletServer(
    {
      rpcUrl: RPC,
      chainId: record.chainId,
      account: record.account,
      budget: record.budget,
      token: record.token,
      fromBlock: BigInt(record.fromBlock),
      relayKey: env.BUDGET_RELAY_KEY,
      agentKey: env.BUDGET_AGENT_KEY,
      agentTokens: new Map([[agentToken, 'openbot']]),
      botToken,
      port: SERVICE_PORT,
      retryCount: 3,
      receiptTimeout: 180_000,
      logRange: network.logRange,
    },
    {
      notify: async (hold) => {
        holds.push({ ...hold, txId: hold.txId.toString(), state: 'waiting' });
        process.stdout.write(
          `Held #${hold.txId}: ${dusd(hold.amount)} DUSD to ${hold.merchant}, waiting for a decision\n`
        );
      },
    }
  );
  const approver = privateKeyToAccount(env.BUDGET_APPROVER_KEY);
  const client = createPublicClient({
    chain: network.chain,
    transport: http(RPC, { retryCount: 3 }),
  });
  const bot = budgetContext({
    client,
    chain: network.chain,
    readAs: approver.address,
    account: record.account,
    budget: record.budget,
    token: record.token,
    signers: { approver },
  });
  const decide = async (txId, decision) => {
    const meta = await signHoldDecision(
      bot,
      'approver',
      BigInt(txId),
      decision
    );
    const response = await fetch(
      `http://127.0.0.1:${SERVICE_PORT}/holds/${txId}/${decision}`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${botToken}` },
        body: json.stringify({ meta }),
      }
    );
    return json.parse(await response.text());
  };
  // A decision the person sent from the page: only for a waiting hold.
  const onDecide = async (request, response) => {
    const { k, txId, decision } = await readForm(request);
    if (request.headers.origin !== origin || !same(k, uiToken)) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    const hold = holds.find((h) => h.txId === txId);
    const valid = ['approve', 'cancel'].includes(decision);
    if (hold?.state === 'waiting' && valid) {
      hold.state = decision === 'approve' ? 'approving…' : 'cancelling…';
      const result = await decide(txId, decision);
      hold.state = result.status ?? result.error ?? 'error';
      hold.tx = result.tx;
      process.stdout.write(
        `Hold #${txId} ${decision}: ${hold.state} ${hold.tx ?? ''}\n`
      );
    }
    response.writeHead(303, { location: '/' }).end();
  };
  // Refuse other host names (DNS rebinding) and anyone without the page's secret. Opening the
  // printed URL once sets the cookie; every later request needs it.
  const admit = (request, response, url) => {
    if (request.headers.host !== `127.0.0.1:${BOT_PORT}`) {
      response.writeHead(403).end('Forbidden');
      return false;
    }
    if (request.method === 'GET' && same(url.searchParams.get('k'), uiToken)) {
      response.writeHead(303, {
        'set-cookie': `approval=${uiToken}; HttpOnly; SameSite=Strict; Path=/`,
        location: '/',
      });
      response.end();
      return false;
    }
    if (!same(cookieToken(request), uiToken)) {
      response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Open the approval URL printed in the terminal.');
      return false;
    }
    return true;
  };
  const botServer = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, origin);
      if (!admit(request, response, url)) return;
      if (request.method === 'POST' && url.pathname === '/decide') {
        await onDecide(request, response);
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(page(record, holds, uiToken));
    } catch (error) {
      response.writeHead(500).end(html(error.shortMessage ?? error.message));
    }
  });
  botServer.listen(BOT_PORT, '127.0.0.1');
  return {
    service,
    botServer,
    agentToken,
    record,
    approvalUrl: `${origin}/?k=${uiToken}`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { agentToken, record, approvalUrl } = await startApprovalBot(
    process.env
  );
  process.stdout.write(
    [
      `Wallet service for the agent: http://127.0.0.1:${SERVICE_PORT} (token below)`,
      `Approval Bot for the person (do not give this URL to the agent): ${approvalUrl}`,
      `Agent API token: ${agentToken}`,
      `Listed merchant: ${record.merchant}`,
      '',
    ].join('\n')
  );
}
