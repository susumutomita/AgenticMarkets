// A budget account on a local Anvil chain only: generated keys, the upstream Bloxchain contracts,
// a cloned account, a DemoToken supply held by the account, and a Budget. Shared by the local runners.
import assert from 'node:assert/strict';
import { BasicFactory } from '@bloxchain/sdk';
import {
  createPublicClient,
  createWalletClient,
  parseEther,
  parseEventLogs,
  parseUnits,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  budgetCode,
  budgetContext,
  configureBudgetAccount,
  tokenCode,
} from './budget.mjs';
import {
  artifact,
  deploy,
  fundedFixture,
  mined,
  upstreamFixture,
} from './governed.mjs';

export const ONE_DAY = 86_400n;
export const usd = (value) => parseUnits(value, 6);
export const SUPPLY = usd('1000');
const CAP = usd('100');
const PERIOD_CAP = usd('150');

export async function localChain(port) {
  const { chain, transport } = fundedFixture(port);
  const client = createPublicClient({ chain, transport: transport() });
  // Refuse anything but a local Anvil before any anvil_* or evm_* call.
  assert.match(
    await client.request({ method: 'web3_clientVersion' }),
    /anvil/i
  );
  assert.equal(await client.getChainId(), 31337);
  // Generated per run and never written anywhere; the wallet service takes them as hex.
  const privateKeys = Object.fromEntries(
    [
      'owner',
      'relay',
      'agent',
      'approver',
      'recovery',
      'merchant',
      'stranger',
    ].map((name) => [name, generatePrivateKey()])
  );
  const keys = Object.fromEntries(
    Object.entries(privateKeys).map(([name, key]) => [
      name,
      privateKeyToAccount(key),
    ])
  );
  const fund = (address, ether) =>
    client.request({
      method: 'anvil_setBalance',
      params: [address, `0x${parseEther(ether).toString(16)}`],
    });
  await fund(keys.owner.address, '2');
  await fund(keys.relay.address, '2');
  const wallet = (key) =>
    createWalletClient({ chain, account: key, transport: transport() });
  return { chain, client, keys, privateKeys, fund, wallet };
}

export async function deployBudgetAccount({ chain, client, keys, wallet }) {
  const ownerWallet = wallet(keys.owner);
  const addresses = await upstreamFixture(client, ownerWallet);
  const factory = new BasicFactory(
    client,
    ownerWallet,
    addresses.factory,
    chain
  );
  const clone = await factory.cloneBlox(
    {
      initialOwner: keys.owner.address,
      broadcaster: keys.relay.address,
      recovery: keys.recovery.address,
      timeLockPeriodSec: ONE_DAY,
    },
    { from: keys.owner.address }
  );
  const [event] = parseEventLogs({
    abi: artifact('BasicFactory').abi,
    eventName: 'BloxCloned',
    logs: (await mined(client, clone.hash)).logs,
  });
  const account = event?.args.clone;
  assert.ok(account, 'Factory mint did not emit a clone');
  const token = await deploy(
    client,
    ownerWallet,
    tokenCode.abi,
    tokenCode.bytecode.object,
    [account, SUPPLY]
  );
  const budget = await deploy(
    client,
    ownerWallet,
    budgetCode.abi,
    budgetCode.bytecode.object,
    [account, token, CAP, PERIOD_CAP, ONE_DAY, [keys.merchant.address]]
  );
  return { addresses, account, token, budget };
}

/** A local account with Budget, configured by the owner's signature. */
export async function configuredLocalBudget(port) {
  const local = await localChain(port);
  const { client, keys } = local;
  const deployed = await deployBudgetAccount(local);
  const ownerCtx = budgetContext({
    client,
    chain: local.chain,
    relay: local.wallet(keys.relay),
    ...deployed,
    signers: { owner: keys.owner },
  });
  const setup = await configureBudgetAccount(ownerCtx, {
    agent: keys.agent.address,
    approver: keys.approver.address,
  });
  return { local, deployed, setup };
}
