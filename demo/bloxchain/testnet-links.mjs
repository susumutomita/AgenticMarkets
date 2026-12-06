// The README's evidence table, generated from a deployment record (Plan.md task 8), so that no
// link is copied by hand. It reads the record only: no network and no keys. Only a finished setup,
// its latest finished payment run and its latest finished refusal are shown.

export const SETUP_STEPS = {
  mint: 'Mint the governed account from the official `BasicFactory`',
  token: 'Deploy `DemoToken` (the account holds the whole supply)',
  budget: 'Deploy `Budget` (listed merchant, caps, account only)',
  'configure-1':
    'Register `pay`, `payLarge` and `approve`; whitelist `Budget` and `DemoToken` as their only targets',
  'configure-2': 'Create `AGENT_ROLE`; the agent may sign `pay` only',
  'configure-3':
    'Create `APPROVER_ROLE`; the approver may sign approve or cancel on held `payLarge` only',
  'configure-4': 'Grant the relay its execute actions',
  'configure-5': 'Grant the owner hold decisions and the allowance',
  allowance: 'Let `Budget` pull DUSD from the account',
};

export const RUN_STEPS = {
  immediate:
    'Allowed: within both caps, settled on the agent’s signature alone',
  largeHeld:
    'Held: 500 DUSD is over the cap, so the relay files it as a held request',
  largeApproved:
    'Approved by the approver’s signature, settled before the time lock ends',
  cancelHeld: 'Held: 300 DUSD',
  cancelled: 'Cancelled by the approver’s signature',
  agentSignedHeld: 'Held: 200 DUSD',
  agentSignedHoldCancelled:
    'Cancelled by the approver after the agent’s own approval was refused',
  unknownMerchant: 'Rejected on chain: 5 DUSD to an unlisted merchant',
  unknownMerchantLarge:
    'Rejected on chain: 500 DUSD to an unlisted merchant, not held for approval',
};

export const REFUSALS = {
  agentSkipsHold:
    'A 500 DUSD `payLarge` in one step, skipping the hold: signed by the agent, sent by the relay',
};

/** The latest entry that finished; a stopped run or refusal is never shown. */
const finished = (entries) =>
  entries.filter(({ complete }) => complete === true).at(-1);

const short = (hash) => `${hash.slice(0, 10)}…${hash.slice(-4)}`;

/** Markdown for the README from a deployment record, or an explanation of what is missing. */
export function markdownEvidence(record) {
  if (record.complete !== true) {
    return 'The setup in this record did not finish; there is nothing to publish.\n';
  }
  const tx = (hash) => `[${short(hash)}](${record.explorer}/tx/${hash})`;
  const address = (value) =>
    `[${short(value)}](${record.explorer}/address/${value})`;
  const lines = [
    `Network: ${record.network} (chain ${record.chainId}).`,
    '',
    `- Governed account: ${address(record.account)}, minted by the official \`BasicFactory\` ${address(record.official.factory)}`,
    `- \`Budget\`: ${address(record.budget)}`,
    `- \`DemoToken\` (DUSD): ${address(record.token)}`,
    '',
    '| Setup step | Transaction |',
    '| --- | --- |',
    ...record.setup.map(
      ({ step, tx: hash }) => `| ${SETUP_STEPS[step] ?? step} | ${tx(hash)} |`
    ),
  ];
  const run = finished(record.runs);
  if (run) {
    lines.push(
      '',
      `Payment run at ${run.at}:`,
      '',
      '| Payment | Recorded by the account | Transaction |',
      '| --- | --- | --- |',
      ...Object.entries(run.sent).map(
        ([step, hash]) =>
          `| ${RUN_STEPS[step] ?? step} | ${run.recorded?.[step] ?? 'see the transaction'} | ${tx(hash)} |`
      ),
      '',
      `The wallet service refused these before sending, so no transaction exists: an approval relayed with the agent’s token (HTTP ${run.notSent.agentTokenDecides}), and an approval signed by the agent (\`${run.notSent.agentSignedApproval}\`).`
    );
  } else {
    lines.push('', 'No finished payment run is recorded yet.');
  }
  const refusal = finished(record.refusals ?? []);
  if (refusal) {
    lines.push(
      '',
      'Sent to be refused:',
      '',
      '| Request | Result | Transaction |',
      '| --- | --- | --- |',
      `| ${REFUSALS[refusal.step] ?? refusal.step} | ${refusal.result} | ${tx(refusal.tx)} |`,
      '',
      'The wallet service never sends this request. The script signs it with the agent’s key and sends it with the relay’s key straight to the account, as a bypassed wallet service could. The account reverts the whole transaction, so it is mined with a failed status and leaves no record on the account. `NoPermission` names the relay as the caller: `payLarge` has no one-step action, so no role can hold one. The error name comes from simulating the same call before sending.'
    );
  }
  return `${lines.join('\n')}\n`;
}
