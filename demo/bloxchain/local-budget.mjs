// A budget account on a local Anvil chain only: generated keys, the upstream Bloxchain contracts,
// a cloned account, a DemoToken supply held by the account, and a Budget. Shared by the local runners.
import assert from 'node:assert/strict';
import { createPublicClient, createWalletClient, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  budgetContext,
  configureBudgetAccount,
  DEMO_RULES,
  deployBudget,
  usd,
} from './budget.mjs';
import { fundedFixture, upstreamFixture } from './governed.mjs';

export { ONE_DAY, usd } from './budget.mjs';
export const SUPPLY = usd('1000');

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
  const deployed = await deployBudget({
    client,
    chain,
    ownerWallet,
    factory: addresses.factory,
    relay: keys.relay.address,
    recovery: keys.recovery.address,
    merchants: [keys.merchant.address],
    supply: SUPPLY,
    rules: DEMO_RULES,
  });
  return {
    addresses,
    account: deployed.account,
    token: deployed.token,
    budget: deployed.budget,
  };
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
