// Helpers shared by the scripts that drive a Bloxchain governed account: meta-tx signing,
// owner-signed configuration batches, role grants, and reading inner outcomes and reverts.
// Nothing here assumes a local chain; a ctx carries the client, the account and its keys.
import assert from 'node:assert/strict';
import {
  createBitmapFromActions,
  encodeAddFunctionToRole,
  explainError,
  GAS_ENVELOPE,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GUARD_CONTROLLER_OPERATION_TYPES as GC_OP,
  GuardController,
  guardConfigBatchExecutionParams,
  MetaTransactionSigner,
  metaTxDeadlineFor,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RBAC,
  RUNTIME_RBAC_OPERATION_TYPES as RBAC_OP,
  RoleConfigActionType,
  readInnerOutcomes,
  roleConfigBatchExecutionParams,
  TxAction,
} from '@bloxchain/sdk';
import { encodeFunctionData, recoverAddress } from 'viem';
import { mined } from './governed.mjs';

export const SEND_GAS = 1_500_000n;
export const GUARD_BATCH_GAS = 3_000_000n;
export const BATCH_OVERHEAD_GAS = 500_000n;
const META_TX_TTL_SEC = 600;

export const bitmap = (...actions) => createBitmapFromActions(actions);

/** The single inner record a governed call leaves on the account: COMPLETED, FAILED or CANCELLED. */
export function innerOutcome(receipt, account, errorAbi) {
  const outcomes = readInnerOutcomes(receipt, {
    address: account,
    abi: errorAbi,
  });
  assert.equal(outcomes.length, 1, 'Expected exactly one inner record');
  const [outcome] = outcomes;
  return {
    txId: outcome.txId,
    status: outcome.statusName,
    error: outcome.failure?.errorName,
  };
}

/**
 * An outer revert: name it from eth_call, then prove it on chain with a mined reverted tx.
 * Nothing is sent if the call would succeed, or if `expect` is given and the simulation names
 * another error. The transaction is signed with every field filled and sent raw, so no RPC
 * method that simulates first (eth_estimateGas, eth_fillTransaction) can refuse it on the way.
 * `onSent` hears the hash before the receipt wait, which `timeout` (ms) bounds.
 */
export async function onChainRevert(
  client,
  wallet,
  call,
  errorAbi,
  { expect, timeout = 30_000, onSent = () => undefined } = {}
) {
  const abi = [...call.abi, ...errorAbi];
  let explained;
  try {
    await client.simulateContract({
      ...call,
      abi,
      gas: SEND_GAS,
      account: wallet.account,
    });
  } catch (error) {
    explained = explainError(error, { abi: errorAbi });
  }
  assert.ok(explained, `${call.functionName} unexpectedly succeeded`);
  assert.equal(explained.kind, 'revert', explained.message);
  if (expect !== undefined) assert.equal(explained.errorName, expect);
  const { address } = wallet.account;
  const fees = await client.estimateFeesPerGas();
  const serializedTransaction = await wallet.account.signTransaction({
    type: 'eip1559',
    chainId: await client.getChainId(),
    nonce: await client.getTransactionCount({ address, blockTag: 'pending' }),
    to: call.address,
    data: encodeFunctionData({
      abi,
      functionName: call.functionName,
      args: call.args,
    }),
    gas: SEND_GAS,
    maxFeePerGas: fees.maxFeePerGas,
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
  });
  const hash = await client.sendRawTransaction({ serializedTransaction });
  onSent(hash);
  const receipt = await client.waitForTransactionReceipt({ hash, timeout });
  assert.equal(receipt.status, 'reverted');
  return { error: explained.errorName, args: explained.args, tx: hash };
}

/** Signs meta-transactions for the account with one key; checks each signature recovers to it. */
export function metaSigner(ctx, key) {
  const reader = new GuardController(
    ctx.client,
    undefined,
    ctx.account,
    ctx.chain
  );
  const builder = new MetaTransactionSigner(
    ctx.client,
    undefined,
    ctx.account,
    ctx.chain
  );
  const params = async (handler, action) =>
    reader.createMetaTxParams(
      ctx.account,
      handler,
      action,
      await metaTxDeadlineFor(ctx.client, META_TX_TTL_SEC),
      0n,
      key.address
    );
  const signed = async (unsigned) => {
    const signature = await key.sign({ hash: unsigned.message });
    const recovered = await recoverAddress({
      hash: unsigned.message,
      signature,
    });
    assert.equal(recovered.toLowerCase(), key.address.toLowerCase());
    return { ...unsigned, signature };
  };
  return {
    address: key.address,
    async forNew({
      handler,
      action,
      target,
      selector,
      params: data,
      gas,
      operation,
    }) {
      return signed(
        await builder.createUnsignedMetaTransactionForNew(
          {
            requester: key.address,
            target,
            value: 0n,
            gasLimit: gas,
            operationType: operation,
            executionSelector: selector,
            executionParams: data,
          },
          await params(handler, action)
        )
      );
    },
    async forExisting(txId, handler, action) {
      return signed(
        await builder.createUnsignedMetaTransactionForExisting(
          txId,
          await params(handler, action)
        )
      );
    },
  };
}

const configGas = (kind) =>
  // With GAS_ENVELOPE.guardConfigBatch (1,000,000) as both limits, a batch of two
  // REGISTER_FUNCTION and two whitelist adds reverted once at 970,903 gas used; out of gas inferred.
  kind === 'guard' ? GUARD_BATCH_GAS : GAS_ENVELOPE.roleConfigBatch;

/** A configuration batch ('guard' or 'roles') signed by one signer; nothing is sent. */
export function configBatchMeta(ctx, signer, kind, actions) {
  const { client, addresses } = ctx;
  const guardKind = kind === 'guard';
  const definition = guardKind
    ? addresses.GuardControllerDefinitions
    : addresses.RuntimeRBACDefinitions;
  return signer.forNew({
    handler: guardKind
      ? GC.GUARD_CONFIG_BATCH_META_SELECTOR
      : RBAC.ROLE_CONFIG_BATCH_META_SELECTOR,
    action: TxAction.SIGN_META_REQUEST_AND_APPROVE,
    target: ctx.account,
    selector: guardKind
      ? GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR
      : RBAC.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
    operation: guardKind
      ? GC_OP.CONTROLLER_CONFIG_BATCH
      : RBAC_OP.ROLE_CONFIG_BATCH,
    params: guardKind
      ? guardConfigBatchExecutionParams(client, definition, actions)
      : roleConfigBatchExecutionParams(client, definition, actions),
    gas: configGas(kind),
  });
}

/** One configuration batch signed by the owner and sent by the relay ('guard' or 'roles'). */
export async function ownerBatch(ctx, kind, actions) {
  const { client, guard, roles, relay } = ctx;
  const guardKind = kind === 'guard';
  const meta = await configBatchMeta(ctx, ctx.owner, kind, actions);
  const options = {
    from: relay.account.address,
    gas: configGas(kind) + BATCH_OVERHEAD_GAS,
  };
  const tx = guardKind
    ? await guard.guardConfigBatchRequestAndApprove(meta, options)
    : await roles.roleConfigBatchRequestAndApprove(meta, options);
  const receipt = await mined(client, tx.hash, ctx.receiptTimeout);
  return { receipt, outcome: innerOutcome(receipt, ctx.account, ctx.errorAbi) };
}

/** An ADD_FUNCTION_TO_ROLE action for a role batch. */
export function grant(ctx, role, selector, actions, handlers) {
  return {
    actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
    data: encodeAddFunctionToRole(
      ctx.client,
      ctx.addresses.RuntimeRBACDefinitions,
      role,
      {
        functionSelector: selector,
        grantedActionsBitmap: bitmap(...actions),
        handlerForSelectors: handlers,
      }
    ),
  };
}
