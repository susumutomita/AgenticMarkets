import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { markdownEvidence } from './testnet-links.mjs';

const hash = (digit) => `0x${digit.repeat(64)}`;
const address = (digit) => `0x${digit.repeat(40)}`;
const record = (overrides = {}) => ({
  network: 'base-sepolia',
  chainId: 84532,
  explorer: 'https://sepolia.basescan.org',
  official: { factory: address('f') },
  complete: true,
  account: address('a'),
  budget: address('b'),
  token: address('c'),
  setup: [
    { step: 'mint', tx: hash('1') },
    { step: 'configure-1', tx: hash('2') },
  ],
  runs: [
    {
      at: '2026-12-07T00:00:00.000Z',
      complete: true,
      sent: { immediate: hash('3'), unknownMerchant: hash('4') },
      recorded: {
        immediate: 'COMPLETED',
        unknownMerchant: 'FAILED (UnknownMerchant)',
      },
      notSent: {
        agentTokenDecides: 403,
        agentSignedApproval: 'SignerNotAuthorized',
      },
    },
  ],
  ...overrides,
});

describe('README の証拠の表', () => {
  it('口座、Budget、トークンのアドレスを、記録のエクスプローラーへのリンクにする', () => {
    const text = markdownEvidence(record());
    assert.match(
      text,
      /Governed account: \[0xaaaaaaaa…aaaa\]\(https:\/\/sepolia\.basescan\.org\/address\/0xa{40}\)/
    );
    assert.match(text, /official `BasicFactory` \[0xffffffff…ffff\]/);
  });

  it('作成の手順ごとに、説明とトランザクションのリンクを並べる', () => {
    const text = markdownEvidence(record());
    assert.match(
      text,
      /\| Mint the governed account from the official `BasicFactory` \| \[0x11111111…1111\]\(https:\/\/sepolia\.basescan\.org\/tx\/0x1{64}\) \|/
    );
    assert.match(text, /\| Register `pay`, `payLarge` and `approve`/);
  });

  it('支払いごとに、口座が記録した結果を添える', () => {
    const text = markdownEvidence(record());
    assert.match(text, /\| Allowed: within both caps.* \| COMPLETED \|/);
    assert.match(
      text,
      /\| Rejected on chain: 5 DUSD to an unlisted merchant \| FAILED \(UnknownMerchant\) \|/
    );
  });

  it('送られなかった拒否は、トランザクションがないと書く', () => {
    assert.match(
      markdownEvidence(record()),
      /no transaction exists: .*HTTP 403.*`SignerNotAuthorized`/
    );
  });

  it('途中で止まった実行は使わず、最後に終わった実行を使う', () => {
    const finished = record().runs[0];
    const stopped = {
      at: '2026-12-08T00:00:00.000Z',
      complete: false,
      sent: { immediate: hash('9') },
      recorded: { immediate: 'COMPLETED' },
    };
    const text = markdownEvidence(record({ runs: [finished, stopped] }));
    assert.match(text, /Payment run at 2026-12-07/);
    assert.doesNotMatch(text, /0x99999999/);
  });

  it('終わった実行がなければ、そう書く', () => {
    const text = markdownEvidence(
      record({ runs: [{ ...record().runs[0], complete: false }] })
    );
    assert.match(text, /No finished payment run is recorded yet/);
  });

  it('わざと送って拒否された依頼を、口座の記録とは別の表に結果とリンクつきで載せる', () => {
    const text = markdownEvidence(
      record({
        refusals: [
          {
            at: '2026-12-07T01:00:00.000Z',
            step: 'agentSkipsHold',
            complete: true,
            tx: hash('5'),
            result: 'REVERTED (NoPermission)',
          },
        ],
      })
    );
    assert.match(
      text,
      /\| Request \| Result \| Transaction \|\n\| --- \| --- \| --- \|\n\| A 500 DUSD `payLarge` in one step, skipping the hold: signed by the agent, sent by the relay \| REVERTED \(NoPermission\) \| \[0x55555555…5555\]\(https:\/\/sepolia\.basescan\.org\/tx\/0x5{64}\) \|/
    );
    assert.match(text, /leaves no record on the account/);
    assert.match(text, /`NoPermission` names the relay as the caller/);
  });

  it('拒否の依頼がなければ、その表を出さない', () => {
    assert.doesNotMatch(markdownEvidence(record()), /Sent to be refused/);
  });

  it('受領を待つ前に止まった拒否の依頼は使わず、最後に終わったものを使う', () => {
    const done = {
      at: '2026-12-07T01:00:00.000Z',
      step: 'agentSkipsHold',
      complete: true,
      tx: hash('5'),
      result: 'REVERTED (NoPermission)',
    };
    const stopped = {
      at: '2026-12-07T02:00:00.000Z',
      step: 'agentSkipsHold',
      complete: false,
      tx: hash('6'),
      error: 'Timed out while waiting for transaction',
    };
    const text = markdownEvidence(record({ refusals: [done, stopped] }));
    assert.match(text, /0x55555555/);
    assert.doesNotMatch(text, /0x66666666/);
    assert.doesNotMatch(
      markdownEvidence(record({ refusals: [stopped] })),
      /Sent to be refused/
    );
  });

  it('終わった支払いの実行がなくても、終わった拒否の依頼は載せる', () => {
    const text = markdownEvidence(
      record({
        runs: [],
        refusals: [
          {
            at: '2026-12-07T01:00:00.000Z',
            step: 'agentSkipsHold',
            complete: true,
            tx: hash('5'),
            result: 'REVERTED (NoPermission)',
          },
        ],
      })
    );
    assert.match(text, /No finished payment run is recorded yet/);
    assert.match(text, /REVERTED \(NoPermission\)/);
  });

  it('作成が終わっていない記録からは、何も載せない', () => {
    assert.match(
      markdownEvidence(record({ complete: false })),
      /did not finish; there is nothing to publish/
    );
  });
});
