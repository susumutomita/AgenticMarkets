import assert from 'node:assert/strict';
import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { officialTestnetPlan } from './governed.mjs';

const official = officialTestnetPlan();
const rpc = createPublicClient({
  chain: sepolia,
  transport: http('https://ethereum-sepolia-rpc.publicnode.com', {
    timeout: 8000,
    retryCount: 0,
  }),
});
assert.equal(await rpc.getChainId(), official.chainId);
for (const [role, address] of Object.entries(official)) {
  if (role === 'chainId') continue;
  const bytecode = await rpc.getCode({ address });
  assert.ok(bytecode && bytecode !== '0x', `No deployed bytecode for ${role}`);
}
process.stdout.write(
  `${JSON.stringify({ ...official, mode: 'read-only' }, null, 2)}\n`
);
