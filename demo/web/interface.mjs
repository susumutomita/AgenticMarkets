const status = document.querySelector('#message');
const timeline = document.querySelector('#events');
const balances = document.querySelector('#balances');
const proof = document.querySelector('#receipt');
const proofBox = document.querySelector('#evidence');
const buttons = Array.from(document.querySelectorAll('[data-mode]'));

function item(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

function explain(event) {
  switch (event.kind) {
    case 'order':
      return `Buyer requests work · quote ${event.price} / cap ${event.limit}`;
    case 'funded':
      return `Escrow holds ${event.amount} credits`;
    case 'delivered':
      return `Worker delivered file · SHA-256 ${event.artifactHash.slice(0, 10)}…`;
    case 'verified':
      return event.passed
        ? 'Verifier checked the requirements and signed PASS'
        : `Verifier signed FAIL · ${event.errors.join(', ')}`;
    case 'paid':
      return `Escrow paid the worker ${event.amount} credits`;
    case 'refunded':
      return `Escrow returned ${event.amount} credits to the buyer`;
    case 'blocked':
      return `Order blocked · ${event.reason}`;
    default:
      return event.kind;
  }
}

const outcomes = {
  paid: 'Paid after verification.',
  refunded: 'Failed verification. Worker received nothing.',
  blocked: 'Blocked before assignment. No credits moved.',
};

const governedButton = document.querySelector('[data-mode="governed"]');
try {
  const capabilityResponse = await fetch('/api/capabilities');
  if (capabilityResponse.ok) {
    governedButton.hidden = !(await capabilityResponse.json()).governed;
  }
} catch {
  // The default SQLite demo is still available without the optional integration.
  governedButton.hidden = true;
}

function showGoverned(result) {
  const steps = [
    'Worker delivered the report configuration',
    'Independent verifier checked the artifact',
    'Official Bloxchain SDK configured the account and its roles',
    'Approved reward contract paid the worker',
    'Unlisted reward contract reverted on-chain',
  ];
  for (const step of steps) timeline.append(item('li', step));
  for (const [label, count] of [
    ['Worker reward', result.paid],
    ['Unlisted target payout', result.rejectedPayout],
  ]) {
    balances.append(item('dt', label), item('dd', String(count)));
  }
  proof.textContent = JSON.stringify(result, null, 2);
  proofBox.hidden = false;
  status.textContent = 'Bloxchain proof verified on the local EVM.';
}

for (const button of buttons) {
  button.addEventListener('click', async () => {
    for (const candidate of buttons) candidate.disabled = true;
    timeline.replaceChildren();
    balances.replaceChildren();
    proofBox.hidden = true;
    proof.textContent = '';
    status.textContent = 'Running the deal…';
    try {
      const isGoverned = button.dataset.mode === 'governed';
      const response = await fetch(isGoverned ? '/api/governed' : '/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: button.dataset.mode }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (isGoverned) {
        showGoverned(result);
        return;
      }
      for (const event of result.events)
        timeline.append(item('li', explain(event)));
      for (const [role, value] of Object.entries(result.balances)) {
        balances.append(item('dt', role), item('dd', String(value)));
      }
      proof.textContent = JSON.stringify(
        {
          artifact: result.artifact,
          publicKey: result.verifierPublicKey,
          receipt: result.receipt,
        },
        null,
        2
      );
      proofBox.hidden = result.receipt === null;
      status.textContent = outcomes[result.state];
    } catch (error) {
      status.textContent = `Could not complete this run: ${error.message}`;
    } finally {
      for (const candidate of buttons) candidate.disabled = false;
    }
  });
}
