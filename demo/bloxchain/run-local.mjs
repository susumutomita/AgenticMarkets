import { runGovernedDemo } from './governed.mjs';

try {
  const result = await runGovernedDemo({
    port: Number(process.argv[2] ?? 8545),
    rewardPath: new URL(
      '../../contracts/out/DemoReward.sol/DemoReward.json',
      import.meta.url
    ),
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
