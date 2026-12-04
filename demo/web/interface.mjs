const browserSandbox = document.body.dataset.mode === 'browser-sandbox';
const status = document.querySelector('#message');
const outcome = document.querySelector('#outcome');
const resultTitle = document.querySelector('#result-title');
const timeline = document.querySelector('#events');
const balances = document.querySelector('#balances');
const proof = document.querySelector('#receipt');
const proofBox = document.querySelector('#evidence');
const form = document.querySelector('#order-form');
const run = document.querySelector('#run-order');
const chain = document.querySelector('#chain-panel');
const governed = document.querySelector('#run-governed');
const copyButton = document.querySelector('#copy-proof');

const messages = {
  paid: [
    'Reward released',
    'PAID',
    'The delivery met the order. The worker received 125 test credits.',
  ],
  refunded: [
    'Delivery rejected',
    'REFUNDED',
    'The delivery failed the check. The buyer was refunded and the worker received nothing.',
  ],
  blocked: [
    'Quote exceeds budget',
    'NOT FUNDED',
    'The job did not start. No credits moved.',
  ],
};

function item(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function explain(event) {
  switch (event.kind) {
    case 'order':
      return `Buyer accepted a quote of ${event.price} with a cap of ${event.limit}.`;
    case 'funded':
      return `Escrow reserved ${event.amount} credits.`;
    case 'delivered':
      return `Worker delivered the configuration. Artifact SHA-256: ${event.artifactHash.slice(0, 10)}…`;
    case 'verified':
      return event.passed
        ? 'The independent verifier signed PASS.'
        : `The verifier signed FAIL: ${event.errors.join(', ')}.`;
    case 'paid':
      return `The worker received ${event.amount} credits.`;
    case 'refunded':
      return `The buyer received ${event.amount} credits back.`;
    case 'blocked':
      return `The order was blocked: ${event.reason}.`;
    default:
      return event.kind;
  }
}

function showBalances(entries) {
  for (const [role, value] of entries) {
    const cell = item('div', '');
    cell.append(item('dt', role), item('dd', String(value)));
    balances.append(cell);
  }
}

function showProof(value) {
  proof.textContent = JSON.stringify(value, null, 2);
  proofBox.hidden = false;
  copyButton.hidden = !navigator.clipboard;
}

function announce([heading, badge, summary]) {
  resultTitle.textContent = heading;
  outcome.textContent = badge;
  status.textContent = summary;
}

function showOrder(result) {
  announce(messages[result.state]);
  for (const event of result.events)
    timeline.append(item('li', explain(event)));
  showBalances([
    ['Buyer', result.balances.buyer],
    ['Worker', result.balances.worker],
    ['Escrow', result.balances.escrow],
  ]);
  if (result.receipt) {
    showProof({
      artifact: result.artifact,
      publicKey: result.verifierPublicKey,
      receipt: result.receipt,
    });
  }
}

function showGoverned(result) {
  announce([
    'One payment. One rejection.',
    'LOCAL EVM',
    'Bloxchain verified both outcomes on the same local chain. Each result has a transaction receipt below.',
  ]);
  for (const step of [
    'The verifier accepted the report configuration.',
    'The official SDK configured the governed account and separate roles.',
    'The approved reward contract paid the worker.',
    'The unlisted reward contract reverted on-chain.',
  ])
    timeline.append(item('li', step));
  showBalances([
    ['Approved payout', result.paid],
    ['Unlisted payout', result.rejectedPayout],
  ]);
  showProof(result);
}

async function execute(endpoint, command, render) {
  for (const button of [run, governed].filter(Boolean)) button.disabled = true;
  timeline.replaceChildren();
  balances.replaceChildren();
  proofBox.hidden = true;
  proofBox.open = false;
  proof.textContent = '';
  copyButton.textContent = 'Copy receipt';
  announce([
    'Verifying the delivery',
    'IN PROGRESS',
    'Waiting for the result…',
  ]);
  try {
    if (browserSandbox) {
      const { runBrowserMarket } = await import('./browser-market.mjs');
      render(await runBrowserMarket(command));
    } else {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      render(result);
    }
  } catch (error) {
    announce(['The run did not finish', 'ERROR', error.message]);
  } finally {
    for (const button of [run, governed].filter(Boolean))
      button.disabled = false;
    document.querySelector('#result-panel').scrollIntoView({ block: 'start' });
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const terms = new FormData(form);
  await execute(
    '/api/run',
    {
      mode: terms.get('delivery'),
      budget: Number(terms.get('budget')),
    },
    showOrder
  );
});

governed?.addEventListener('click', async () => {
  await execute('/api/governed', { mode: 'governed' }, showGoverned);
});

copyButton.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(proof.textContent);
    copyButton.textContent = 'Copied';
  } catch {
    copyButton.textContent = 'Select and copy the receipt';
  }
});

if (!browserSandbox) {
  try {
    const capabilities = await fetch('/api/capabilities');
    if (capabilities.ok) chain.hidden = !(await capabilities.json()).governed;
  } catch {
    chain.hidden = true;
  }
}
