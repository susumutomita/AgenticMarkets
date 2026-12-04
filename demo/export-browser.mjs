import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const directory = process.argv[2];
if (!directory)
  throw new Error(
    'Usage: node demo/export-browser.mjs OUTPUT_DIR [LOCAL_DEMO_MP4]'
  );

const out = resolve(directory);
await mkdir(out, { recursive: true });
for (const asset of [
  'styles.css',
  'interface.mjs',
  'work-policy.mjs',
  'browser-market.mjs',
]) {
  await copyFile(
    new URL(`./web/${asset}`, import.meta.url),
    resolve(out, asset)
  );
}
const video = process.argv[3];
if (video) await copyFile(video, resolve(out, 'walkthrough.mp4'));
const walkthrough = video
  ? '<video controls preload="metadata" playsinline src="./walkthrough.mp4" aria-label="ProofDesk local walkthrough"></video>'
  : '';
const html = (
  await readFile(new URL('./web/index.html', import.meta.url), 'utf8')
)
  .replace('<body>', '<body data-mode="browser-sandbox">')
  .replace('href="/"', 'href="./"')
  .replace('href="/styles.css"', 'href="./styles.css"')
  .replace('src="/interface.mjs"', 'src="./interface.mjs"')
  .replace('TEST MODE', 'BROWSER SANDBOX')
  .replace('<span aria-hidden="true">→</span>', '')
  .replace(
    / {6}<section class="chain"[\s\S]*?<\/section>/,
    `      <section class="chain" aria-labelledby="chain-title">
        <div>
          <p class="eyebrow">Local walkthrough</p>
          <h2 id="chain-title">One payout. One rejection.</h2>
          <p>The browser runs the verification policy and signs its own test receipt. It does not call a server or a blockchain. The separate Bloxchain demo runs real transactions on local Anvil.</p>
          <p><a href="https://github.com/susumutomita/AgenticMarkets/pull/1">Source and local setup</a></p>
        </div>
        ${walkthrough}
      </section>`
  )
  .replace(
    'Local sandbox. No real assets or wallet connection.',
    'The verifier key and ledger are local to this browser run.'
  );
await writeFile(resolve(out, 'index.html'), html);
await writeFile(
  resolve(out, 'styles.css'),
  '\n.chain video { width: 100%; max-width: 900px; border-radius: 12px; background: #121c17; }\n',
  { flag: 'a' }
);
