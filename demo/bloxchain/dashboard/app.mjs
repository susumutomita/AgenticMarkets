// The live dashboard (index.html): reads the deployment record and Base Sepolia directly in the
// browser. It holds no key and sends nothing. `?record=<url>&rpc=<url>` points it at another
// record and RPC, for a local Anvil copy.
import {
  ALL_ERROR_ABI,
  ENGINE_BLOX_EVENTS_ABI,
  readInnerOutcomes,
  TxStatus,
} from '@bloxchain/sdk';
import {
  createPublicClient,
  formatUnits,
  http,
  isAddress,
  parseAbi,
  parseEventLogs,
  parseUnits,
} from 'viem';
import { REFUSALS, RUN_STEPS, SETUP_STEPS } from '../testnet-links.mjs';

// The record and RPC can be overridden only when the page itself is served from this machine,
// so a crafted link cannot point the published page at another record.
const params = new URLSearchParams(location.search);
const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
const RECORD_URL =
  (local && params.get('record')) ||
  'https://raw.githubusercontent.com/susumutomita/AgenticMarkets/main/demo/bloxchain/deployments/base-sepolia.json';
const RPC_URL = (local && params.get('rpc')) || 'https://sepolia.base.org';
const HASH = /^0x[0-9a-fA-F]{64}$/;
const DECIMALS = 6;
// An address that is on no merchant list, for the "unlisted" check.
const UNLISTED = '0x000000000000000000000000000000000000dEaD';

const budgetAbi = parseAbi([
  'function perPaymentCap() view returns (uint256)',
  'function periodCap() view returns (uint256)',
  'function remainingThisPeriod() view returns (uint256)',
  'function merchants(address) view returns (bool)',
  'error UnknownMerchant(address merchant)',
  'error ZeroAmount()',
  'error OverCap(uint256 amount, uint256 cap)',
  'error OverPeriodCap(uint256 spent, uint256 amount, uint256 cap)',
  'error OrderAlreadySettled(bytes32 orderId)',
  'error NotAccount(address caller)',
  'error TransferFailed()',
]);
const tokenAbi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
]);
const errorAbi = [
  ...ALL_ERROR_ABI,
  ...budgetAbi.filter((x) => x.type === 'error'),
];
const STATUS_NAME = Object.fromEntries(
  Object.entries(TxStatus).map(([name, value]) => [value, name])
);

const $ = (id) => document.getElementById(id);
const dusd = (value) =>
  Number(formatUnits(value, DECIMALS)).toLocaleString('en-US', {
    maximumFractionDigits: 2,
  });
const short = (value) => `${value.slice(0, 10)}…${value.slice(-4)}`;
const html = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
  );
const pill = (kind, text) => `<span class="pill ${kind}">${html(text)}</span>`;

let record;
let client;

async function readRules() {
  const read = (address, abi, functionName, args = []) =>
    client.readContract({ address, abi, functionName, args });
  const [balance, perPaymentCap, periodCap, remaining, merchantGot] =
    await Promise.all([
      read(record.token, tokenAbi, 'balanceOf', [record.account]),
      read(record.budget, budgetAbi, 'perPaymentCap'),
      read(record.budget, budgetAbi, 'periodCap'),
      read(record.budget, budgetAbi, 'remainingThisPeriod'),
      read(record.token, tokenAbi, 'balanceOf', [record.merchant]),
    ]);
  return { balance, perPaymentCap, periodCap, remaining, merchantGot };
}

async function refreshStats() {
  const rules = await readRules();
  $('balance').textContent = dusd(rules.balance);
  $('remaining').textContent = dusd(rules.remaining);
  $('periodCap').textContent = dusd(rules.periodCap);
  $('perPayment').textContent = dusd(rules.perPaymentCap);
  $('merchantGot').textContent = dusd(rules.merchantGot);
  const block = await client.getBlockNumber();
  $('status').textContent =
    `Live on ${record.network} (chain ${record.chainId}), block ${block}. Refreshes every 15 seconds.`;
}

async function check(event) {
  event.preventDefault();
  const verdict = $('verdict');
  try {
    const merchants = {
      listed: () => record.merchant,
      unlisted: () => UNLISTED,
      custom: () => $('customAddress').value.trim(),
    };
    const merchant = merchants[$('merchantChoice').value]();
    if (!isAddress(merchant)) throw new Error('Enter a valid address');
    const amount = parseUnits($('amount').value || '0', DECIMALS);
    if (amount <= 0n) throw new Error('Enter an amount above zero');
    const [rules, listed] = await Promise.all([
      readRules(),
      client.readContract({
        address: record.budget,
        abi: budgetAbi,
        functionName: 'merchants',
        args: [merchant],
      }),
    ]);
    const withinCaps =
      amount <= rules.perPaymentCap && amount <= rules.remaining;
    if (!listed) {
      verdict.innerHTML = `${pill('no', 'REJECTED ON CHAIN')} The merchant is not on the list, so <code>Budget</code> refuses it with <code>UnknownMerchant</code>, whatever the amount. No human is asked to approve it.`;
    } else if (withinCaps) {
      verdict.innerHTML = `${pill('ok', 'ALLOWED')} Within ${dusd(rules.perPaymentCap)} per payment and the ${dusd(rules.remaining)} left this period, so it settles on the agent's signature alone.`;
    } else {
      const why =
        amount > rules.perPaymentCap
          ? `over the ${dusd(rules.perPaymentCap)} cap per payment`
          : `over the ${dusd(rules.remaining)} left this period`;
      verdict.innerHTML = `${pill('hold', 'HELD FOR A HUMAN')} It is ${why}, so it can only enter as a held <code>payLarge</code> request and waits until the approver signs approve or cancel. If the agent tries to settle it in one step, the account reverts with <code>NoPermission</code>.`;
    }
  } catch (error) {
    verdict.innerHTML = `<span class="err">${html(error.shortMessage ?? error.message)}</span>`;
  }
}

function renderRoles() {
  const link = (address) => {
    const href = html(`${record.explorer}/address/${address}`);
    return `<a class="mono" href="${href}">${html(short(address))}</a>`;
  };
  $('accounts').innerHTML = [
    `Governed account ${link(record.account)}, minted by the official <code>BasicFactory</code> ${link(record.official.factory)}.`,
    `<code>Budget</code> ${link(record.budget)}, <code>DemoToken</code> (DUSD) ${link(record.token)}.`,
  ].join('<br>');
  const rows = [
    [
      'Agent',
      record.roles.agent,
      'Sign <code>pay</code> within the caps',
      'Pay large in one step (<code>NoPermission</code>); approve its own hold (<code>SignerNotAuthorized</code>)',
    ],
    [
      'Relay',
      record.roles.relay,
      'Send signed requests; file a held request',
      'Settle a held payment on its own (<code>NoPermission</code>)',
    ],
    [
      'Approver',
      record.roles.approver,
      'Sign approve or cancel on a held <code>payLarge</code>',
      'Change a rule or whitelist another contract (<code>SignerNotAuthorized</code>)',
    ],
    [
      'Owner',
      record.roles.owner,
      'Mint, register functions and targets, create roles',
      '—',
    ],
    [
      'Merchant',
      record.merchant,
      'Receive payments (the only listed merchant)',
      '—',
    ],
  ];
  $('roles').innerHTML = rows
    .map(
      ([actor, address, can, cannot]) =>
        `<tr><td><b>${actor}</b></td><td>${link(address)}</td><td>${can}</td><td>${cannot}</td></tr>`
    )
    .join('');
}

const STATUS_KIND = { COMPLETED: 'ok', FAILED: 'no', PENDING: 'hold' };

/** The account's own record of the call in this receipt, as a pill. */
function innerStatus(receipt) {
  const events = parseEventLogs({
    abi: ENGINE_BLOX_EVENTS_ABI,
    logs: receipt.logs.filter(
      (log) => log.address.toLowerCase() === record.account.toLowerCase()
    ),
    eventName: 'TransactionEvent',
  });
  if (events.length === 0) {
    return receipt.status === 'reverted'
      ? '<span class="small">none: the whole call reverted</span>'
      : '—';
  }
  const name = STATUS_NAME[Number(events.at(-1).args.status)] ?? 'UNKNOWN';
  const failed =
    name === 'FAILED'
      ? readInnerOutcomes(receipt, {
          address: record.account,
          abi: errorAbi,
        }).find((outcome) => outcome.failure)
      : undefined;
  const reason = failed?.failure?.errorName
    ? ` (${failed.failure.errorName})`
    : '';
  return pill(STATUS_KIND[name] ?? 'info', `${name}${reason}`);
}

async function rowFor({ label, hash }) {
  const receipt = await client.getTransactionReceipt({ hash });
  const onChain =
    receipt.status === 'success'
      ? pill('ok', 'success')
      : pill('no', 'reverted');
  const href = html(`${record.explorer}/tx/${hash}`);
  return `<tr><td>${html(label)}</td><td>${onChain}</td><td>${innerStatus(receipt)}</td><td><a class="mono" href="${href}">${html(short(hash))}</a></td></tr>`;
}

async function renderTimeline() {
  const finished = (entries) =>
    (entries ?? []).filter(({ complete }) => complete === true).at(-1);
  const plain = (text) => text.replaceAll('`', '');
  const steps = record.setup.map(({ step, tx }) => ({
    label: plain(SETUP_STEPS[step] ?? step),
    hash: tx,
  }));
  const run = finished(record.runs);
  if (run) {
    for (const [step, tx] of Object.entries(run.sent)) {
      steps.push({ label: plain(RUN_STEPS[step] ?? step), hash: tx });
    }
  }
  const refusal = finished(record.refusals);
  if (refusal) {
    steps.push({
      label: `Sent to be refused: ${plain(REFUSALS[refusal.step] ?? refusal.step)}`,
      hash: refusal.tx,
    });
  }
  const rows = [];
  for (const step of steps) rows.push(await rowFor(step));
  $('timeline').innerHTML = rows.join('');
}

/** The record, after checking every value the page puts into a link or a call. */
function checked(value) {
  if (value.complete !== true) {
    throw new Error('The account setup has not finished yet');
  }
  const explorer = new URL(value.explorer);
  if (explorer.protocol !== 'https:' || explorer.pathname !== '/') {
    throw new Error(
      'The record names an explorer that is not a plain https site'
    );
  }
  const addresses = [
    value.account,
    value.budget,
    value.token,
    value.merchant,
    value.official?.factory,
    ...Object.values(value.roles ?? {}),
  ];
  if (!addresses.every((address) => isAddress(address ?? ''))) {
    throw new Error('The record holds a value that is not an address');
  }
  const hashes = [
    ...value.setup.map(({ tx }) => tx),
    ...value.runs.flatMap(({ sent }) => Object.values(sent ?? {})),
    ...(value.refusals ?? []).map(({ tx }) => tx).filter(Boolean),
  ];
  if (!hashes.every((hash) => HASH.test(hash))) {
    throw new Error('The record holds a value that is not a transaction hash');
  }
  return { ...value, explorer: explorer.origin };
}

async function main() {
  $('merchantChoice').addEventListener('change', () => {
    $('customWrap').hidden = $('merchantChoice').value !== 'custom';
  });
  $('check').addEventListener('submit', check);
  try {
    const response = await fetch(RECORD_URL, { cache: 'no-store' });
    if (!response.ok)
      throw new Error(`No deployment record yet (${response.status})`);
    record = checked(await response.json());
    client = createPublicClient({
      transport: http(RPC_URL, { retryCount: 3, timeout: 20_000 }),
    });
    renderRoles();
    await refreshStats();
    setInterval(() => refreshStats().catch(() => undefined), 15_000);
    await renderTimeline();
  } catch (error) {
    $('status').innerHTML =
      `<span class="err">${html(error.shortMessage ?? error.message)}</span>`;
  }
}

main();
