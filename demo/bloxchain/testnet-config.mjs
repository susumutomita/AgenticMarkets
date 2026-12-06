// What the public testnet scripts accept (Plan.md task 8), read from the owner's environment.
// Only the testnets below are allowed, never a mainnet, even though the official address file
// lists mainnets too. Nothing is sent unless BUDGET_SEND=1. A key is checked for shape before use,
// and no error message repeats a key.
import { fileURLToPath } from 'node:url';
import official from '@bloxchain/contracts/official-deployed-addresses.json' with {
  type: 'json',
};
import {
  basicFactorySendGasLimit,
  getOfficialAddress,
  getOfficialBasicMint,
  resolveOfficialNetwork,
} from '@bloxchain/sdk';
import { baseSepolia } from 'viem/chains';

/**
 * Base Sepolia only, the one testnet checked end to end on a fork whose gas matches the real
 * chain (2026-12-06). Sepolia's real mint takes about 77M gas against 16M on an Anvil fork, so
 * the fixed gas limits here are unproven there; OP and Arbitrum Sepolia were not tried.
 * `logRange` is the widest eth_getLogs range the default public RPC serves.
 */
export const TESTNETS = {
  'base-sepolia': { chain: baseSepolia, logRange: 200n },
};

const ADDRESS = /^0x[\da-fA-F]{40}$/;
const PRIVATE_KEY = /^0x[\da-fA-F]{64}$/;

/** The official Bloxchain deployment on one allowed testnet. */
export function officialTestnet(name) {
  const allowed = Object.hasOwn(TESTNETS, name) ? TESTNETS[name] : undefined;
  if (!allowed) {
    throw new Error(
      `BUDGET_NETWORK must be one of ${Object.keys(TESTNETS).join(', ')}`
    );
  }
  const network = resolveOfficialNetwork(official, name);
  const { chain, logRange } = allowed;
  if (network.status !== 'official' || network.chainId !== chain.id) {
    throw new Error(`${name} is not an official Bloxchain testnet`);
  }
  return {
    name,
    chainId: network.chainId,
    explorer: network.explorer,
    chain,
    logRange,
    addresses: {
      ...getOfficialBasicMint(network),
      GuardControllerDefinitions: getOfficialAddress(
        network,
        'GuardControllerDefinitions'
      ),
      RuntimeRBACDefinitions: getOfficialAddress(
        network,
        'RuntimeRBACDefinitions'
      ),
    },
    mintGas: basicFactorySendGasLimit(network),
  };
}

const required = (env, name) => {
  const value = env[name];
  if (value === undefined || value === '')
    throw new Error(`${name} is not set`);
  return value;
};

const address = (env, name) => {
  const value = required(env, name);
  if (!ADDRESS.test(value)) throw new Error(`${name} must be an address`);
  return value;
};

const privateKey = (env, name) => {
  const value = required(env, name);
  if (!PRIVATE_KEY.test(value)) {
    throw new Error(`${name} must be a 32-byte hex private key`);
  }
  return value;
};

function sendFlag(env) {
  const value = env.BUDGET_SEND ?? '0';
  if (value !== '0' && value !== '1') {
    throw new Error('BUDGET_SEND must be 0 or 1');
  }
  return value === '1';
}

export const defaultRecordPath = (name) =>
  fileURLToPath(new URL(`./deployments/${name}.json`, import.meta.url));

/**
 * @param step 'setup' needs the owner and relay keys (both funded) and the addresses of the other
 *   roles; 'run' needs the relay, agent and approver keys; 'refuse' needs the relay and agent
 *   keys; 'links' needs no key.
 */
export function testnetConfigFromEnv(env, step) {
  const network = officialTestnet(required(env, 'BUDGET_NETWORK'));
  const common = {
    network,
    rpcUrl: env.BUDGET_RPC_URL || network.chain.rpcUrls.default.http[0],
    send: sendFlag(env),
    recordPath: env.BUDGET_RECORD || defaultRecordPath(network.name),
  };
  if (step === 'setup') {
    return {
      ...common,
      ownerKey: privateKey(env, 'BUDGET_OWNER_KEY'),
      relayKey: privateKey(env, 'BUDGET_RELAY_KEY'),
      agent: address(env, 'BUDGET_AGENT'),
      approver: address(env, 'BUDGET_APPROVER'),
      recovery: address(env, 'BUDGET_RECOVERY'),
      merchant: address(env, 'BUDGET_MERCHANT'),
    };
  }
  if (step === 'run') {
    return {
      ...common,
      relayKey: privateKey(env, 'BUDGET_RELAY_KEY'),
      agentKey: privateKey(env, 'BUDGET_AGENT_KEY'),
      approverKey: privateKey(env, 'BUDGET_APPROVER_KEY'),
    };
  }
  if (step === 'refuse') {
    return {
      ...common,
      relayKey: privateKey(env, 'BUDGET_RELAY_KEY'),
      agentKey: privateKey(env, 'BUDGET_AGENT_KEY'),
    };
  }
  if (step === 'links') return common;
  throw new Error(`Unknown step ${step}`);
}

/** Every role must be a different address: one key must never hold two of them. */
export function assertDistinct(roles) {
  const seen = new Map();
  for (const [role, value] of Object.entries(roles)) {
    const key = value.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`${role} and ${seen.get(key)} are the same address`);
    }
    seen.set(key, role);
  }
}
