import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertDistinct,
  defaultRecordPath,
  officialTestnet,
  testnetConfigFromEnv,
} from './testnet-config.mjs';

const KEY = (digit) => `0x${digit.repeat(64)}`;
const ADDRESS = (digit) => `0x${digit.repeat(40)}`;
const setupEnv = {
  BUDGET_NETWORK: 'base-sepolia',
  BUDGET_OWNER_KEY: KEY('1'),
  BUDGET_RELAY_KEY: KEY('2'),
  BUDGET_AGENT: ADDRESS('a'),
  BUDGET_APPROVER: ADDRESS('b'),
  BUDGET_RECOVERY: ADDRESS('c'),
  BUDGET_MERCHANT: ADDRESS('d'),
};
const without = (env, name) =>
  Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));
const runEnv = {
  BUDGET_NETWORK: 'base-sepolia',
  BUDGET_RELAY_KEY: KEY('2'),
  BUDGET_AGENT_KEY: KEY('3'),
  BUDGET_APPROVER_KEY: KEY('4'),
};

describe('テストネットの選択', () => {
  it('Base Sepolia の公式デプロイを、チェイン ID とエクスプローラーつきで返す', () => {
    const network = officialTestnet('base-sepolia');
    assert.equal(network.chainId, 84532);
    assert.equal(network.explorer, 'https://sepolia.basescan.org');
    assert.match(network.addresses.factory, /^0x[\da-fA-F]{40}$/);
    assert.match(
      network.addresses.RuntimeRBACDefinitions,
      /^0x[\da-fA-F]{40}$/
    );
  });

  it('Base Sepolia では、公開 RPC のログ検索の上限に合わせて 200 ブロックずつ読む', () => {
    assert.equal(officialTestnet('base-sepolia').logRange, 200n);
  });

  it('ガスがフォークと合わない Sepolia と、試していないテストネットは拒否する', () => {
    for (const name of ['sepolia', 'optimism-sepolia', 'arbitrum-sepolia']) {
      assert.throws(
        () => officialTestnet(name),
        /must be one of base-sepolia$/
      );
    }
  });

  it('公式ファイルに載っていてもメインネットは拒否する', () => {
    for (const name of ['mainnet', 'base', 'arbitrum', 'polygon']) {
      assert.throws(
        () => officialTestnet(name),
        /BUDGET_NETWORK must be one of/
      );
    }
  });

  it('プロトタイプのプロパティ名をネットワーク名として受け付けない', () => {
    assert.throws(() => officialTestnet('constructor'), /must be one of/);
  });
});

describe('口座の作成の設定', () => {
  it('既定では送信せず、公開 RPC と記録の置き場所を補う', () => {
    const config = testnetConfigFromEnv(setupEnv, 'setup');
    assert.equal(config.send, false);
    assert.equal(config.rpcUrl, 'https://sepolia.base.org');
    assert.equal(config.recordPath, defaultRecordPath('base-sepolia'));
    assert.match(config.recordPath, /deployments\/base-sepolia\.json$/);
    assert.equal(config.agent, ADDRESS('a'));
  });

  it('BUDGET_SEND=1 のときだけ送信する', () => {
    assert.equal(
      testnetConfigFromEnv({ ...setupEnv, BUDGET_SEND: '1' }, 'setup').send,
      true
    );
    for (const value of ['yes', 'true', '2']) {
      assert.throws(
        () =>
          testnetConfigFromEnv({ ...setupEnv, BUDGET_SEND: value }, 'setup'),
        /BUDGET_SEND must be 0 or 1/
      );
    }
  });

  it('BUDGET_RPC_URL と BUDGET_RECORD を指定すると、それを使う', () => {
    const config = testnetConfigFromEnv(
      {
        ...setupEnv,
        BUDGET_RPC_URL: 'http://127.0.0.1:8551',
        BUDGET_RECORD: 'records/base-sepolia.json',
      },
      'setup'
    );
    assert.equal(config.rpcUrl, 'http://127.0.0.1:8551');
    assert.equal(config.recordPath, 'records/base-sepolia.json');
  });

  it('足りない変数を名前で示す', () => {
    assert.throws(
      () => testnetConfigFromEnv(without(setupEnv, 'BUDGET_MERCHANT'), 'setup'),
      /BUDGET_MERCHANT is not set/
    );
    assert.throws(
      () => testnetConfigFromEnv({}, 'setup'),
      /BUDGET_NETWORK is not set/
    );
  });

  it('形の違う鍵を拒否し、エラーに鍵の値を含めない', () => {
    const leaked = `0x${'9'.repeat(63)}`;
    assert.throws(
      () =>
        testnetConfigFromEnv(
          { ...setupEnv, BUDGET_OWNER_KEY: leaked },
          'setup'
        ),
      (error) =>
        /BUDGET_OWNER_KEY must be a 32-byte hex private key/.test(
          error.message
        ) && !error.message.includes(leaked)
    );
  });

  it('アドレスの形でない値を拒否する', () => {
    assert.throws(
      () =>
        testnetConfigFromEnv({ ...setupEnv, BUDGET_AGENT: 'agent' }, 'setup'),
      /BUDGET_AGENT must be an address/
    );
  });
});

describe('支払いの実行の設定', () => {
  it('中継、エージェント、承認役の鍵を読む', () => {
    const config = testnetConfigFromEnv(runEnv, 'run');
    assert.equal(config.relayKey, KEY('2'));
    assert.equal(config.agentKey, KEY('3'));
    assert.equal(config.approverKey, KEY('4'));
    assert.equal(config.ownerKey, undefined);
  });

  it('承認役の鍵がないと始めない', () => {
    assert.throws(
      () => testnetConfigFromEnv(without(runEnv, 'BUDGET_APPROVER_KEY'), 'run'),
      /BUDGET_APPROVER_KEY is not set/
    );
  });

  it('拒否の依頼を送る手順は、中継とエージェントの鍵だけを読む', () => {
    const config = testnetConfigFromEnv(
      without(runEnv, 'BUDGET_APPROVER_KEY'),
      'refuse'
    );
    assert.equal(config.relayKey, KEY('2'));
    assert.equal(config.agentKey, KEY('3'));
    assert.equal(config.approverKey, undefined);
    assert.equal(config.send, false);
    assert.throws(
      () => testnetConfigFromEnv(without(runEnv, 'BUDGET_AGENT_KEY'), 'refuse'),
      /BUDGET_AGENT_KEY is not set/
    );
  });

  it('記録から表を作る手順は、鍵を求めない', () => {
    const config = testnetConfigFromEnv(
      { BUDGET_NETWORK: 'base-sepolia' },
      'links'
    );
    assert.equal(config.recordPath, defaultRecordPath('base-sepolia'));
    assert.equal(config.send, false);
  });

  it('知らない手順名を拒否する', () => {
    assert.throws(() => testnetConfigFromEnv(runEnv, 'deploy'), /Unknown step/);
  });
});

describe('役割のアドレスの重複', () => {
  it('大文字と小文字の違いだけの同じアドレスを、役割の名前つきで拒否する', () => {
    assert.throws(
      () =>
        assertDistinct({
          agent: ADDRESS('a'),
          approver: ADDRESS('A'),
        }),
      /approver and agent are the same address/
    );
  });

  it('すべて違えば通す', () => {
    assert.doesNotThrow(() =>
      assertDistinct({ owner: ADDRESS('1'), relay: ADDRESS('2') })
    );
  });
});
