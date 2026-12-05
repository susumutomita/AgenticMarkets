import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { runGovernedDemo } from './governed.mjs';

const { values } = parseArgs({
  options: {
    simulator: { type: 'string' },
    sha256: { type: 'string' },
    python: { type: 'string' },
    delivery: { type: 'string' },
    budget: { type: 'string' },
    port: { type: 'string', default: '8545' },
    'reward-artifact': {
      type: 'string',
      default: fileURLToPath(
        new URL(
          '../../contracts/out/DemoReward.sol/DemoReward.json',
          import.meta.url
        )
      ),
    },
  },
});
if (!values.simulator || !/^[a-f0-9]{64}$/.test(values.sha256 ?? '')) {
  throw new Error('Provide --simulator PATH --sha256 DIGEST');
}
const result = await runGovernedDemo({
  port: Number(values.port),
  rewardPath: values['reward-artifact'],
  exercise: {
    simulator: values.simulator,
    sha256: values.sha256,
    python: values.python,
    deliveryPath: values.delivery,
    budget: values.budget,
  },
});
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
