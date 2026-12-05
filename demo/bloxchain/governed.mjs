import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import official from '@bloxchain/contracts/official-deployed-addresses.json' with {
  type: 'json',
};
import {
  assertInnerSuccess,
  BasicFactory,
  basicFactorySendGasLimit,
  createBitmapFromActions,
  EngineBlox,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  GAS_ENVELOPE,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GUARD_CONTROLLER_OPERATION_TYPES as GC_OP,
  GuardConfigActionType,
  GuardController,
  getOfficialAddress,
  getOfficialBasicMint,
  guardConfigBatchExecutionParams,
  MetaTransactionSigner,
  metaTxDeadlineFor,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RBAC,
  RUNTIME_RBAC_OPERATION_TYPES as RBAC_OP,
  RoleConfigActionType,
  RuntimeRBAC,
  resolveOfficialNetwork,
  roleConfigBatchExecutionParams,
  TxAction,
  TxStatus,
} from '@bloxchain/sdk';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeAbiParameters,
  http,
  parseAbiParameters,
  parseEther,
  parseEventLogs,
  recoverAddress,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createVerifier, prepareDemoWork } from '../market.mjs';
import { inspectExercise } from './tenkacloud-evidence.mjs';

const transfer = EngineBlox.ERC20_TRANSFER_SELECTOR;
const value = 125n;
const packages = new URL(
  './node_modules/@bloxchain/contracts/artifacts/',
  import.meta.url
);
const artifact = (name) =>
  JSON.parse(readFileSync(new URL(`${name}.json`, packages), 'utf8'));

function linkedCode({ bytecode, linkReferences }, addresses) {
  let code = bytecode.slice(2);
  for (const libraries of Object.values(linkReferences)) {
    for (const [name, entries] of Object.entries(libraries)) {
      const address = addresses[name];
      assert.match(
        address ?? '',
        /^0x[\da-f]{40}$/i,
        `Missing linked library ${name}`
      );
      for (const { start, length } of entries) {
        assert.equal(length, 20);
        const offset = start * 2;
        code =
          code.slice(0, offset) + address.slice(2) + code.slice(offset + 40);
      }
    }
  }
  assert.match(code, /^[\da-f]+$/i);
  return `0x${code}`;
}

async function mined(client, hash) {
  const receipt = await client.waitForTransactionReceipt({
    hash,
    timeout: 30_000,
  });
  assert.equal(receipt.status, 'success', hash);
  return receipt;
}

async function deploy(client, wallet, abi, bytecode, args = []) {
  const tx = await wallet.deployContract({ abi, bytecode, args });
  const receipt = await mined(client, tx);
  assert.ok(receipt.contractAddress);
  return receipt.contractAddress;
}

async function upstreamFixture(client, wallet) {
  const libraries = {};
  for (const name of [
    'EngineBlox',
    'SecureOwnableDefinitions',
    'RuntimeRBACDefinitions',
    'GuardControllerDefinitions',
  ]) {
    const definition = artifact(name);
    libraries[name] = await deploy(
      client,
      wallet,
      definition.abi,
      linkedCode(definition, libraries)
    );
  }
  const implementationArtifact = artifact('BasicAccount');
  const implementation = await deploy(
    client,
    wallet,
    implementationArtifact.abi,
    linkedCode(implementationArtifact, libraries)
  );
  const factoryArtifact = artifact('BasicFactory');
  const factory = await deploy(
    client,
    wallet,
    factoryArtifact.abi,
    linkedCode(factoryArtifact, libraries),
    [implementation]
  );
  return { ...libraries, factory, implementation };
}

function signerFor(client, chain, treasury, ownerAddress, signDigest) {
  const signer = new MetaTransactionSigner(client, undefined, treasury, chain);
  const reader = new GuardController(client, undefined, treasury, chain);
  return async (intent) => {
    const meta = await reader.createMetaTxParams(
      treasury,
      intent.handler,
      TxAction.SIGN_META_REQUEST_AND_APPROVE,
      await metaTxDeadlineFor(client, 600),
      0n,
      ownerAddress
    );
    const unsigned = await signer.createUnsignedMetaTransactionForNew(
      {
        requester: ownerAddress,
        target: intent.target,
        value: 0n,
        gasLimit: intent.gas,
        operationType: intent.operation,
        executionSelector: intent.selector,
        executionParams: intent.params,
      },
      meta
    );
    const signature = await signDigest(unsigned.message);
    const recovered = await recoverAddress({
      hash: unsigned.message,
      signature,
    });
    assert.equal(recovered.toLowerCase(), ownerAddress.toLowerCase());
    return { ...unsigned, signature };
  };
}

async function applied(client, tx) {
  const receipt = await mined(client, tx.hash);
  const results = assertInnerSuccess(receipt);
  assert.ok(
    results.some(({ status }) => Number(status) === TxStatus.COMPLETED),
    'No completed inner execution'
  );
  return receipt;
}

async function configure(client, treasury, reward, setup) {
  const { addresses, guard, roles, sign, broadcaster } = setup;
  const guardDefinition = addresses.GuardControllerDefinitions;
  const allow = [
    {
      actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
      data: encodeAddTargetToWhitelist(
        client,
        guardDefinition,
        transfer,
        reward
      ),
    },
  ];
  const approved = await sign({
    target: treasury,
    handler: GC.GUARD_CONFIG_BATCH_META_SELECTOR,
    selector: GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
    operation: GC_OP.CONTROLLER_CONFIG_BATCH,
    params: guardConfigBatchExecutionParams(client, guardDefinition, allow),
    gas: GAS_ENVELOPE.guardConfigBatch,
  });
  const guardTx = await applied(
    client,
    await guard.guardConfigBatchRequestAndApprove(approved, {
      from: broadcaster,
      gas: GAS_ENVELOPE.guardConfigBatch,
    })
  );
  const roleDefinition = addresses.RuntimeRBACDefinitions;
  const grants = [
    [EngineBlox.OWNER_ROLE, TxAction.SIGN_META_REQUEST_AND_APPROVE],
    [EngineBlox.BROADCASTER_ROLE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
  ].map(([role, action]) => ({
    actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
    data: encodeAddFunctionToRole(client, roleDefinition, role, {
      functionSelector: transfer,
      grantedActionsBitmap: createBitmapFromActions([action]),
      handlerForSelectors: [GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR],
    }),
  }));
  const role = await sign({
    target: treasury,
    handler: RBAC.ROLE_CONFIG_BATCH_META_SELECTOR,
    selector: RBAC.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
    operation: RBAC_OP.ROLE_CONFIG_BATCH,
    params: roleConfigBatchExecutionParams(client, roleDefinition, grants),
    gas: GAS_ENVELOPE.roleConfigBatch,
  });
  const rolesTx = await applied(
    client,
    await roles.roleConfigBatchRequestAndApprove(role, {
      from: broadcaster,
      gas: GAS_ENVELOPE.roleConfigBatch,
    })
  );
  assert.ok(
    (await guard.getFunctionWhitelistTargets(transfer)).some(
      (v) => v.toLowerCase() === reward.toLowerCase()
    )
  );
  return { guard: guardTx.transactionHash, roles: rolesTx.transactionHash };
}

function fundedFixture(port) {
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
  const endpoint = `http://127.0.0.1:${port}`;
  const chain = defineChain({
    id: 31337,
    name: 'Local Anvil',
    nativeCurrency: { name: 'Local test Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [endpoint] } },
  });
  return {
    chain,
    transport: () => http(endpoint, { retryCount: 0, timeout: 10_000 }),
  };
}

export async function runGovernedDemo({
  port = 8545,
  rewardPath,
  exercise,
} = {}) {
  const evidence = exercise && inspectExercise(exercise);
  if (evidence && evidence.state !== 'accepted') return evidence;
  if (evidence) assert.equal(evidence.credit, Number(value));
  const { chain, transport } = fundedFixture(port);
  const client = createPublicClient({ chain, transport: transport() });
  const node = await client.request({ method: 'web3_clientVersion' });
  assert.match(node, /anvil/i);
  assert.equal(await client.getChainId(), 31337);
  const ownerKey = generatePrivateKey();
  const signer = privateKeyToAccount(ownerKey);
  const broadcaster = privateKeyToAccount(generatePrivateKey());
  const recovery = privateKeyToAccount(generatePrivateKey()).address;
  const worker = privateKeyToAccount(generatePrivateKey()).address;
  for (const address of [signer.address, broadcaster.address]) {
    await client.request({
      method: 'anvil_setBalance',
      params: [address, `0x${parseEther('2').toString(16)}`],
    });
  }
  const owner = createWalletClient({
    chain,
    account: signer,
    transport: transport(),
  });
  const relay = createWalletClient({
    chain,
    account: broadcaster,
    transport: transport(),
  });
  const addresses = await upstreamFixture(client, owner);
  return executeGoverned({
    client,
    owner,
    relay,
    chain,
    addresses,
    recovery,
    worker,
    rewardPath,
    evidence,
    signDigest: (hash) => signer.sign({ hash }),
  });
}

async function executeGoverned(inputs) {
  const {
    client,
    owner,
    relay,
    chain,
    addresses,
    recovery,
    worker,
    rewardPath,
    evidence,
    signDigest,
    mintGas,
  } = inputs;
  const signer = owner.account;
  const broadcaster = relay.account;
  const factory = new BasicFactory(
    client,
    owner,
    addresses.factory,
    chain,
    mintGas
  );
  const clone = await factory.cloneBlox(
    {
      initialOwner: signer.address,
      broadcaster: broadcaster.address,
      recovery,
      timeLockPeriodSec: 86_400n,
    },
    { from: signer.address }
  );
  const minted = await mined(client, clone.hash);
  const [event] = parseEventLogs({
    abi: artifact('BasicFactory').abi,
    eventName: 'BloxCloned',
    logs: minted.logs,
  });
  const treasury = event?.args.clone;
  assert.ok(treasury, 'Factory mint did not emit a clone');
  assert.equal(await factory.isClone(treasury), true);
  const rewardCode = JSON.parse(readFileSync(rewardPath, 'utf8'));
  let { artifactHash, delivery } = evidence ?? {};
  if (!evidence) {
    const work = prepareDemoWork('accepted');
    delivery = work.artifact;
    const verdict = createVerifier().inspect(
      treasury,
      'weekly-report',
      work.order,
      delivery
    );
    assert.equal(verdict.claims.passed, true);
    assert.equal(work.order.price, Number(value));
    artifactHash = verdict.claims.artifactHash;
  }
  const args = [treasury, worker, value, `0x${artifactHash}`];
  const reward = await deploy(
    client,
    owner,
    rewardCode.abi,
    rewardCode.bytecode.object,
    args
  );
  const rejectedTarget = await deploy(
    client,
    owner,
    rewardCode.abi,
    rewardCode.bytecode.object,
    args
  );
  const guard = new GuardController(client, relay, treasury, chain);
  const roles = new RuntimeRBAC(client, relay, treasury, chain);
  const sign = signerFor(client, chain, treasury, signer.address, signDigest);
  const config = await configure(client, treasury, reward, {
    addresses,
    guard,
    roles,
    sign,
    broadcaster: broadcaster.address,
  });
  const intent = (target) =>
    sign({
      target,
      handler: GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
      selector: transfer,
      operation: GC_OP.CONTROLLER_OPERATION,
      gas: 150_000n,
      params: encodeAbiParameters(parseAbiParameters('address, uint256'), [
        worker,
        value,
      ]),
    });
  const credit = (address) =>
    client.readContract({
      address,
      abi: rewardCode.abi,
      functionName: 'balanceOf',
      args: [worker],
    });
  const allowed = await applied(
    client,
    await guard.requestAndApproveExecution(await intent(reward), {
      from: broadcaster.address,
      gas: 1_500_000n,
    })
  );
  assert.equal(await credit(reward), value);
  assert.equal(
    await client.readContract({
      address: reward,
      abi: rewardCode.abi,
      functionName: 'acceptedArtifactHash',
    }),
    `0x${artifactHash}`
  );

  const rejected = await rejectUnlisted({
    client,
    relay,
    guard,
    treasury,
    broadcaster: broadcaster.address,
    meta: await intent(rejectedTarget),
  });
  assert.equal(await credit(rejectedTarget), 0n);
  return {
    chainId: await client.getChainId(),
    factory: addresses.factory,
    treasury,
    reward,
    rejectedTarget,
    worker,
    mint: minted.transactionHash,
    ...config,
    allowed: allowed.transactionHash,
    rejected,
    paid: Number(await credit(reward)),
    rejectedPayout: Number(await credit(rejectedTarget)),
    delivery,
    artifactHash,
    ...(evidence ? { proof: evidence.proof } : {}),
  };
}

async function rejectUnlisted({
  client,
  relay,
  guard,
  treasury,
  broadcaster,
  meta,
}) {
  // A failing simulation alone is not evidence of an on-chain rejection.
  await assert.rejects(
    client.simulateContract({
      address: treasury,
      abi: [
        ...guard.abi,
        ...artifact('EngineBlox').abi.filter(
          ({ type, name }) =>
            type === 'error' && name === 'TargetNotWhitelisted'
        ),
      ],
      functionName: 'requestAndApproveExecution',
      args: [meta],
      account: broadcaster,
      gas: 1_500_000n,
    }),
    (error) => {
      const current = error.walk?.(
        (cause) => cause.data?.errorName === 'TargetNotWhitelisted'
      );
      const exact = current?.data?.errorName === 'TargetNotWhitelisted';
      if (!exact && !/TargetNotWhitelisted/.test(error.message)) throw error;
      return true;
    }
  );
  // Broadcast the known rejected case only on the explicitly validated test chain.
  const hash = await relay.writeContract({
    address: treasury,
    abi: guard.abi,
    functionName: 'requestAndApproveExecution',
    args: [meta],
    gas: 1_500_000n,
  });
  const receipt = await client.waitForTransactionReceipt({
    hash,
    timeout: 30_000,
  });
  assert.equal(receipt.status, 'reverted');
  return hash;
}

/**
 * The public runner has no credential store and never creates or funds a wallet.
 * Integrators must supply two dedicated, already-funded Sepolia signing clients.
 */
export async function runSepoliaDemo(inputs) {
  const { client, owner, relay, recovery, worker, exercise } = inputs;
  const evidence = exercise && inspectExercise(exercise);
  if (evidence && evidence.state !== 'accepted') return evidence;
  if (evidence) assert.equal(evidence.credit, Number(value));
  const network = resolveOfficialNetwork(official, 11155111);
  const mint = getOfficialBasicMint(network);
  const addresses = {
    ...mint,
    GuardControllerDefinitions: getOfficialAddress(
      network,
      'GuardControllerDefinitions'
    ),
    RuntimeRBACDefinitions: getOfficialAddress(
      network,
      'RuntimeRBACDefinitions'
    ),
  };
  assert.equal(
    client.chain?.id,
    network.chainId,
    'Choose Sepolia for the public client'
  );
  for (const connected of [client, owner, relay]) {
    assert.equal(
      await connected.getChainId(),
      network.chainId,
      'Only Sepolia testnet is allowed'
    );
  }
  const roles = [
    owner.account?.address,
    relay.account?.address,
    recovery,
    worker,
  ];
  for (const address of roles) assert.match(address ?? '', /^0x[\da-f]{40}$/i);
  assert.equal(
    new Set(roles.map((address) => address.toLowerCase())).size,
    roles.length
  );
  for (const address of Object.values(addresses)) {
    const code = await client.getCode({ address });
    assert.ok(
      code && code !== '0x',
      `Missing official Sepolia deployment: ${address}`
    );
  }
  for (const address of roles.slice(0, 2)) {
    assert.ok(
      (await client.getBalance({ address })) > 0n,
      'Fund the dedicated wallet with testnet ETH first'
    );
  }
  return executeGoverned({
    ...inputs,
    evidence,
    chain: client.chain,
    addresses,
    mintGas: basicFactorySendGasLimit(network),
  });
}

export function officialTestnetPlan() {
  const network = resolveOfficialNetwork(official, 11155111);
  return {
    chainId: network.chainId,
    ...getOfficialBasicMint(network),
    guard: getOfficialAddress(network, 'GuardControllerDefinitions'),
    roles: getOfficialAddress(network, 'RuntimeRBACDefinitions'),
  };
}
