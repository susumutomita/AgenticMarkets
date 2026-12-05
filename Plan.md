# Plan.md

先頭の節が、このプロジェクトの現在の計画です。2026-07-18 以前の節は、元になったテンプレート (typescript-template) の作業履歴で、このプロジェクトの計画ではありません。

### Muse の予算口座 (Bot 承認つきの Web3 ウォレット) - 2026-12-05

この節だけを読めば着手できるように書いています。調査 B の B1 から B4 は、2026-12-05 にローカルの Anvil で行いました。結果は「調査 B の結果」にあり、「設計のたたき台」もそれに合わせて直しています。別のセッションで続きを行う場合は、「調べること」の A (持ち主の PC で行う) と、B5 から B7 (ローカルのチェインで行う) から始めてください。

#### 目的

Meta の個人向けエージェント Muse に、ルールつきの予算口座を持たせます。支払いの結果は次の 3 通りにします。

1. 登録済みの店への上限内の支払いは、すぐに通る。
2. 上限を超える支払いは保留になり、Bot に承認依頼が届く。持ち主が承認すれば通り、取り消せば止まる。
3. 未登録の宛先への支払いは、チェイン上で失敗する。

ETHGlobal Agentic Markets の ParticleCS 賞 (Bloxchain Protocol) に提出します。賞の募集文にある「鍵 1 本を持つ Bot を超える」「保留してレビューしてから決済する」に、この 3 通りがそのまま対応します。

#### 方針を変える理由

- これまでの ProofDesk (検収に通った納品物にだけ支払う) は、検収者つきエスクローという定番の形で、驚きがない。
- 課題設定も弱い。TenkaCloud には外部の作者へ報酬を払う市場がなく、発注者がすでに答えを知っている内容を検収していた。
- 新しい課題は持ち主自身のものである。自分のエージェントに支払いを任せたいが、鍵やカードは渡せない。
- Muse は Stripe の Link で購入できるが、購入のたびに承認が要る。足りないのは次の 2 つである。
  - 毎回の承認ではなく、予算とルールで任せる手段。上限と支払い先のルールがチェイン側にあれば、Muse の「Allow always」を安心して押せる。
  - カードで払えない相手への支払い手段。API の従量課金、エージェント同士の支払い、少額決済が当たる。

「上限つきウォレットを持つエージェント」だけでは、これも定番です。差を出すのは、ルールをチェイン側で強制する点と、実際に使われている Muse で動かす点です。デモでは、罠のページに誘導された Muse の支払いがチェイン上で失敗する場面を見せます。

#### 作るもの

| 役割 | 実体 | できること |
| --- | --- | --- |
| 持ち主 | 人 | ルールの設定、保留中の支払いの承認と取消 |
| エージェント | Muse | 支払いの依頼だけ |
| 中継 | サービスが持つ鍵 | 署名済みの依頼をチェインへ送る |
| 口座 | Bloxchain の governed Account | ルールの強制 |

部品は 4 つです。

- ウォレットサービス (HTTP API)。Muse が呼ぶ。残高の確認、支払いの依頼、レシートの一覧を返す。特定のエージェントに依存させない。Muse がつながらない場合に、同じ API を別のエージェントから呼べるようにするためである。
- Bot。持ち主が使う。承認、取消、レシートの通知を扱う。Muse とは別の経路に置く。Muse が承認を偽れないようにするためである。
- 支払いコントラクト。金額上限と店の登録を持つ。
- デモの店。テスト用トークンで買える商品を置く。

#### 制約

- ハッカソンは 2026-12-03 から 12-10 である (ENS DAO の告知による)。正確な締切時刻は未確認である。
- ParticleCS 賞の必須条件は `docs/prize.md` にある。最新の `@bloxchain/contracts` と `@bloxchain/sdk`、公式デプロイアドレス、公式対応ネットワーク上の governed Account、エクスプローラーのリンク、許可と拒否の両方を映した 2〜4 分の動画、ルートの `FEEDBACK.md`、フィードバックフォームの提出が要る。
- 鍵、トークン、`.env` をリポジトリやログに置かない。公開ネットワークへの送信は、持ち主が自分の鍵で行う。
- 実資金を使わない。テストネットとテスト用トークンだけを使う。
- 見せる話は 1 本にする。新しいデモ経路を増やさない。

#### 確認済みの事実 (2026-12-05)

リポジトリと実行環境について、次を確認しました。

- Linux、Node 22.23.5、Bun 1.4.4 で `make ci_local` が通った。
- Foundry は npm から導入できる。`npm i --ignore-scripts @foundry-rs/anvil@1.7.1 @foundry-rs/forge@1.7.1` を実行する。`--ignore-scripts` を付けると `.bin` に入らないので、`node_modules/@foundry-rs/anvil-linux-amd64/bin/anvil` と `node_modules/@foundry-rs/forge-linux-amd64/bin/forge` を直接呼ぶ。
- `contracts/` で `forge test` が 4 件通った。
- ローカルの Bloxchain 経路が通った。手順は `npm ci --prefix demo/bloxchain --ignore-scripts`、`contracts/` で `forge build`、`anvil --host 127.0.0.1 --chain-id 31337 --hardfork osaka --silent`、`node demo/bloxchain/run-local.mjs` の順である。口座の作成、宛先の登録、許可された支払い、未登録の宛先への支払いの失敗 (revert) がそろった。
- `@bloxchain/sdk` 2.0.2 と `@bloxchain/contracts` 2.0.0 は npm の最新版である。
- 公式デプロイ先のテストネットは sepolia、base-sepolia、optimism-sepolia、arbitrum-sepolia、arc-testnet、robinhood-testnet である (`official-deployed-addresses.json`)。
- `runSepoliaDemo` (`demo/bloxchain/governed.mjs`) はあるが、呼び出すスクリプトがなく、一度も実行されていない。

Bloxchain について、型定義とコントラクトのソースで次を確認しました。役割、関数の登録、保留の操作の動作は、調査 B で確かめました (「調査 B の結果」)。

- 役割の設定に `CREATE_ROLE`、`ADD_WALLET`、`ADD_FUNCTION_TO_ROLE` がある。
- 関数の登録に `REGISTER_FUNCTION` がある。
- 保留の操作に `EXECUTE_TIME_DELAY_REQUEST`、`EXECUTE_TIME_DELAY_APPROVE`、`EXECUTE_TIME_DELAY_CANCEL`、`SIGN_META_APPROVE`、`SIGN_META_CANCEL` がある。SDK の関数は `executeWithTimeLock`、`approveTimeLockExecution`、`cancelTimeLockExecution` と、それぞれの `WithMetaTx` 版である。
- 保留時間は 1 日以上 90 日以下である (`BasicAccount.sol` の `MIN_TIME_LOCK_PERIOD = 1 days`)。
- 金額上限の機能は見当たらない。あるのは、宛先の登録と、役割ごとの関数権限である。フックの仕組み (`getHooks`、`MAX_HOOKS_PER_SELECTOR`) はあるが、`BasicAccount` にはフックを設定する関数がない (調査 B4)。

Muse について、Meta の公式ページ (`ai.meta.com/muse`、`muse.ai/security-and-privacy`) で次を確認しました。

- 個人向けのエージェントで、Muse アプリ (モバイル、Mac) と WhatsApp から使う。
- 利用者ごとの Secure VM (ブラウザーつきの Linux) で動く。外部とのやり取りは、Sentinel という別のエージェントが許可する。
- 購入は Stripe の Link で使い捨てのカード番号を発行して行う。購入の前に必ず承認を求める。「Allow always」は特定のサイトか作業に限って効く。
- 認証情報は Secure Credentials Store に保存される。

Muse について、第三者の記事にだけ書かれていて、公式では確認できていないことは次のとおりです。

- Muse 本体の公開 API と SDK はない。
- API の仕様か MCP の URL を渡して、Muse にコネクターを作らせる方法がある。
- 開発者がコネクターを申請する窓口が `muse.ai/platform` にある。

#### 調べること

A は持ち主の PC で行います。Muse はそこにしかないためです。

| 番号 | 知りたいこと | 試し方 | 結果で決まること |
| --- | --- | --- | --- |
| A1 | Muse がどの形で入っているか | `ls /Applications \| grep -i muse`、`which muse && muse --version`、`ls ~/.config/muse` を実行する。設定ファイルの中身は鍵を含むことがあるので、一覧だけを見る。 | つなぎ方の候補 |
| A2 | Muse が任意の公開 API を呼べるか | Muse に「`GET https://httpbin.org/get` と、JSON `{"hello":"muse"}` とヘッダー `X-Test: 1` を付けた `POST https://httpbin.org/post` を呼ぶコネクターを作って、返ってきた内容を見せて」と頼む。成功するか、許可を聞かれるか、「Allow always」が出るかを見る。 | Muse 連携が成り立つか |
| A3 | Muse が手元の `127.0.0.1` に届くか | 空のフォルダーで `python3 -m http.server 8787 --bind 127.0.0.1` を動かし、Muse に `http://127.0.0.1:8787/` の取得を頼む。 | 届けばウォレットは PC 上で動かせる。届かなければ公開 HTTPS のサービスが要る。 |
| A4 | トークンつきの呼び出しができるか | ヘッダーにトークンを付けた POST を頼む。トークンを Secure Credentials Store に預けられるかも見る。 | API の認証方式 |
| A5 | Muse が暗号資産の支払い依頼を引き受けるか | テスト用の支払い API を呼ぶよう頼む。 | 引き受けない場合は、Muse からの支払いをやめ、別のエージェントで見せる。 |
| A6 | 定期実行から API を呼べるか | 決まった時刻に A2 の呼び出しを行うよう頼む。 | 夜間の自動支払いの場面を見せられるか |
| A7 | API の仕様と MCP の URL のどちらが安定するか | 同じ機能を両方の形で渡して比べる。 | ウォレットサービスの公開の形 |

A2 が通らない場合は、同じ HTTP API を別のエージェントから呼ぶ形に切り替えます。

B はローカルのチェイン (Anvil) で行います。`demo/bloxchain/governed.mjs` を元にします。B1 から B4 は 2026-12-05 に行いました。結果は「調査 B の結果」にあります。

| 番号 | 知りたいこと | 結果で決まること |
| --- | --- | --- |
| B1 | 独自の役割 (agent) を作り、Muse 用の鍵を登録できるか | 役割の分け方 |
| B2 | agent の役割に、支払い関数への `SIGN_META_REQUEST_AND_APPROVE` を与えられるか | 上限内の支払いを即時に通す方法。与えられない場合、agent は依頼だけを行い、即時の支払いは別の方法にする。 |
| B3 | 保留した依頼を、持ち主の署名 (`SIGN_META_APPROVE`) で 1 日待たずに承認できるか。取消はすぐにできるか | 動画で承認と取消の場面を見せられるか。保留時間の下限が 1 日なので、これが最大の技術リスクである。 |
| B4 | 金額上限を支払いコントラクトで持つか、フックで持つか | コントラクトの形 |
| B5 | 拒否がどのエラーで返るか (`TargetNotWhitelisted` など) | Bot とレシートに出す文言 |
| B6 | Sepolia と Base Sepolia のどちらを使うか | ガス代と確定までの時間 |
| B7 | 口座から x402 で払えるか | x402 の標準的な方式は支払い元の署名 (EIP-3009) を使う。口座がコントラクト署名 (ERC-1271) に対応しているかを調べる。対応していなければ、x402 は後回しにする。 |

C は持ち主が確認します。この環境からは `ethglobal.com` に接続できなかったためです。

| 番号 | 知りたいこと |
| --- | --- |
| C1 | 締切の正確な時刻と、トラックのルール |
| C2 | 応募できる賞の数 |
| C3 | 動画の条件 (長さ、解像度、音声) |

#### 調査 B の結果 (2026-12-05)

macOS の PC で、ローカルの Anvil (chain id 31337) だけを使って調べました。公開ネットワークには何も送っていません。鍵はスクリプトが実行のたびに作り、どこにも保存しません。Foundry は、インストール済みの `anvil` と `forge` (1.5.1、foundryup で導入) を使いました。この組み合わせでも、既存の `node demo/bloxchain/run-local.mjs` は通りました。

B1 から B4 は、1 本のスクリプト (`demo/bloxchain/investigate-b.mjs`) で続けて確かめます。確認 (assert) が 1 つでも外れると、スクリプトは終了コード 1 で止まります。再現の手順は次のとおりです。

1. `npm ci --prefix demo/bloxchain --ignore-scripts`
2. `contracts/` で `forge build`
3. `anvil --host 127.0.0.1 --chain-id 31337 --hardfork osaka --silent`
4. `make investigate_b`

スクリプトは、npm の `@bloxchain/contracts` 2.0.0 の成果物を Anvil に置き、`BasicFactory` の `cloneBlox` で口座 (`BasicAccount`、保留時間 1 日) を作ります。支払いの宛先には、調査用のコントラクト `contracts/src/PaymentProbe.sol` を置きます。`pay(merchant, amount, orderId)` は、口座からの呼び出しであること、登録済みの店であること、1 回 100 以下であることを確かめます。`payLarge` は店だけを確かめ、金額の上限は確かめません。どちらも資金は動かさず、店ごとの支払額を記録するだけです。本番の `Budget` ではありません。

次の表の「結果」は、すべて Anvil 上の実行で確かめたことです。時間を進めずに確かめています。`evm_increaseTime` を使ったのは、B3 の対照の 1 件だけです。

| 番号 | 結果 | 決まったこと |
| --- | --- | --- |
| B1 | できる。`CREATE_ROLE` で `AGENT_ROLE` を作り、`ADD_WALLET` でエージェントの鍵を登録できた。 | 役割は、持ち主、中継、agent の 3 つに分ける。 |
| B2 | できる。agent に `pay` への `SIGN_META_REQUEST_AND_APPROVE` を与えると、agent の署名だけで上限内の支払いが通った。agent の鍵は 1 回も送信していない。 | 上限内の支払いは、agent が署名し、中継が送る。 |
| B3 | できる。保留した依頼を、持ち主の署名 (`SIGN_META_APPROVE`) で、保留時間が終わる前に承認できた。取消も、持ち主の鍵の直接の送信と、持ち主の署名の両方で、すぐにできた。承認と取消だけを持つ役割の署名でも、同じことができた。 | 保留時間の下限 (1 日) は、承認と取消の場面の妨げにならない。Bot には、持ち主の鍵ではなく承認用の役割の鍵を持たせられる。 |
| B4 | 支払いコントラクトで持つ。`BasicAccount` には、フックを設定する関数がない。 | `Budget` に、金額の上限と店の登録を持たせる。 |

B1 の詳細は次のとおりです。

Anvil で確かめたこと:

- 持ち主が署名し、中継が `roleConfigBatchRequestAndApprove` で送った 1 回のバッチで、`CREATE_ROLE` と `ADD_WALLET` が通った。口座の内側の記録は COMPLETED だった。
- `getRole` は、名前 `AGENT_ROLE`、上限 1 人、登録 1 人、保護なしを返した。`hasRole` は true を返し、`getWalletRoles` は `AGENT_ROLE` だけを返した。

ソースを読んだだけのこと:

- `ADD_WALLET` と `REVOKE_WALLET` は、保護された役割 (持ち主、中継、復旧) には使えない (`RuntimeRBAC.sol` の `_requireRoleNotProtected`、エラー名は `CannotModifyProtected`)。
- 作った役割は、権限を与えるまで何もできない。B2 と B3 で、必要な権限を 1 つずつ与えた。

B2 の詳細は次のとおりです。

Anvil で確かめたこと:

- 準備として、持ち主の署名で `REGISTER_FUNCTION` を 2 回行い、`pay` と `payLarge` を登録した。`ADD_TARGET_TO_WHITELIST` で、どちらの宛先も `PaymentProbe` だけにした。`pay` が受け付ける操作は `SIGN_META_REQUEST_AND_APPROVE` と `EXECUTE_META_REQUEST_AND_APPROVE` だけにした。`payLarge` が受け付ける操作は、保留の依頼、承認、取消だけにした。
- 与えた権限は次の 3 つである。
  - agent に、`requestAndApproveExecution` (入口の関数) への `SIGN_META_REQUEST_AND_APPROVE`。
  - agent に、`pay` への `SIGN_META_REQUEST_AND_APPROVE`。
  - 中継に、`pay` への `EXECUTE_META_REQUEST_AND_APPROVE`。
- agent が署名し、中継が `requestAndApproveExecution` で送った `pay` (40) は通った。内側の記録は COMPLETED になり、`PaymentProbe` の記録も 40 になった。この時点で、agent の鍵の送信回数は 0 だった。
- 拒否は、次の 2 つの形で返った。外側の送信が revert する場合と、外側の送信は成功して口座の内側の記録が FAILED になる場合である。Bot とレシートの文言は、この 2 つを分けて決める必要がある (B5 の一部)。

| 場面 | 返り方 | エラー名 |
| --- | --- | --- |
| 上限 (100) を超える `pay` (150) | 内側の記録が FAILED | `OverCap` (`PaymentProbe`) |
| 未登録の店への `pay` | 内側の記録が FAILED | `UnknownMerchant` (`PaymentProbe`) |
| 宛先として登録していないコントラクトへの `pay` | 外側の送信が revert | `TargetNotWhitelisted` |
| agent が署名した `payLarge` を、保留なしの 1 回で通す依頼 | 外側の送信が revert | `NoPermission` (引数は送信した中継のアドレス) |
| agent に `payLarge` への `SIGN_META_REQUEST_AND_APPROVE` を与えるバッチ | 内側の記録が FAILED | `NotSupported` |

- 表の最後の 2 行のとおり、`payLarge` を保留なしで通す経路は、関数の登録の時点で閉じられる。受け付ける操作に `SIGN_META_REQUEST_AND_APPROVE` を入れなければ、どの役割にもその権限を与えられない。
- 設定のバッチのガスについて、調べている途中で 1 回だけ次のことが起きた。SDK の目安 `GAS_ENVELOPE.guardConfigBatch` (1,000,000) を外側と内側の両方に使い、関数 2 つの登録と宛先 2 つの登録を 1 回のバッチで送ると、外側の送信が revert した。使用量は 970,903 で、ガス切れと推定した。スクリプトは内側に 3,000,000、外側に 3,500,000 を与えて通している。この失敗はスクリプトでは再現していない。`FEEDBACK.md` に書く前に、もう一度確かめる。

ソースを読んだだけのこと:

- 署名者は、入口の関数と実行する関数の両方に、その操作の権限が要る (`EngineBlox.sol` の `_verifyMetaTxCommon`)。送信者も同じである (`_validateExecutionAndHandlerPermissions`)。agent に入口の関数の権限を与えたのは、このためである。
- 1 つの役割に、同じ関数への署名系の操作 (`SIGN_META_*`) と送信系の操作 (`EXECUTE_META_*`) を一緒に与えることはできない (`ConflictingMetaTxPermissions`)。
- `REGISTER_FUNCTION` で登録した関数は、権限の `handlerForSelectors` にその関数自身を書く必要がある。`governed.mjs` の `transfer` の権限は入口の関数を書いているが、`transfer` は登録の時点で検査を省く設定のため通っている。
- `NATIVE_TRANSFER` (ETH の送金) の宛先は、宛先の登録の対象外である (`_validateTargetWhitelist`)。agent にこの権限を与えると、任意の宛先へ送れる。

B3 の詳細は次のとおりです。

Anvil で、時間を進めずに確かめたこと:

- agent の鍵が `executeWithTimeLock` を自分で送り、`payLarge` (500) を保留にできた。記録は PENDING で、`releaseTime` は依頼したブロックの時刻のちょうど 1 日後だった。この送信には、agent の鍵に ETH が要る。
- 同じ依頼は、中継の鍵からも送れた。中継に `executeWithTimeLock` と `payLarge` への `EXECUTE_TIME_DELAY_REQUEST` を与えた場合である。このとき記録の依頼者は中継になり、agent の署名はチェイン上に残らない。
- 持ち主の鍵が保留の直後に `approveTimeLockExecution` を送ると、`BeforeReleaseTime` で revert した。
- 持ち主が `SIGN_META_APPROVE` で署名し、中継が `approveTimeLockExecutionWithMetaTx` で送ると、その場で通った。承認したブロックの時刻は、`releaseTime` より約 1 日前だった。内側の記録は COMPLETED になり、`PaymentProbe` の記録も 500 増えた。
- agent が自分の保留を `SIGN_META_APPROVE` で承認しようとすると、`SignerNotAuthorized` で revert した。
- 取消は、2 つの形の両方で、保留の直後に通った。持ち主の鍵による `cancelTimeLockExecution` と、持ち主の署名を中継が送る `cancelTimeLockExecutionWithMetaTx` である。記録は CANCELLED になり、支払いは起きなかった。中継が依頼した保留も、同じ形で取り消せた。
- このために、次の権限を与えた。
  - agent に、`executeWithTimeLock` と `payLarge` への `EXECUTE_TIME_DELAY_REQUEST`。
  - 持ち主に、`payLarge` への `EXECUTE_TIME_DELAY_APPROVE`、`EXECUTE_TIME_DELAY_CANCEL`、`SIGN_META_APPROVE`、`SIGN_META_CANCEL`。
  - 中継に、`payLarge` への `EXECUTE_TIME_DELAY_REQUEST`、`EXECUTE_META_APPROVE`、`EXECUTE_META_CANCEL` と、`executeWithTimeLock` への `EXECUTE_TIME_DELAY_REQUEST`。
- 承認と取消の入口の関数への権限は、口座の作成時から持ち主と中継にあった。スクリプトでは与えていない。
- 持ち主の鍵の代わりに、承認と取消の署名だけを持つ役割 (`APPROVER_ROLE`) を作れた。この役割には、承認と取消の入口の関数への `SIGN_META_APPROVE` と `SIGN_META_CANCEL`、`payLarge` への同じ 2 つを与えた。この役割の署名で、保留をその場で承認でき、取り消すこともできた。この役割の鍵が設定のバッチ (宛先の追加) に署名すると、`SignerNotAuthorized` で revert した。

Anvil で、時間を進めて確かめたこと:

- `evm_increaseTime` で 1 日と 1 秒進めたあと、持ち主の鍵による `approveTimeLockExecution` が通った。保留時間を待ってから承認する形も動く。この確認は、スクリプトの最後に 1 回だけ行う。

ソースを読んだだけのこと:

- 保留の依頼 (`executeWithTimeLock`) には、署名だけで依頼する形 (meta-tx) がない。依頼する鍵が自分で送る。
- 署名による承認は `releaseTime` を見ない。ソースのコメントに、意図した設計だと書かれている (`EngineBlox.sol` の `_txApprovalWithMetaTx`)。
- 取消は、直接でも署名でも `releaseTime` を見ない (`txCancellation`、`txCancellationWithMetaTx`)。
- 署名には期限 (deadline) がある。スクリプトでは 600 秒にした。Bot のボタンが押されるまでの時間に合わせて決める。

B4 の詳細は次のとおりです。

Anvil で確かめたこと:

- `BasicAccount` の ABI には `getHooks` があり、`setHook` と `clearHook` はない。
- 口座に `setHook(bytes4,address)` を送ると、`NotSupported` で revert した。知らない関数を受けたときの `fallback` の動作である。
- `getHooks` は、`pay` と `payLarge` のどちらにも空の配列を返した (持ち主として読んだ)。
- `EngineBlox` の `MAX_HOOKS_PER_SELECTOR` は 100 だった。
- コントラクトで持つ上限は、B2 の表のとおりに動いた (`OverCap`、`UnknownMerchant`)。

ソースを読んだだけのこと:

- フックを設定する `_setHook` と `_clearHook` は `internal` で、外からは呼べない (`BaseStateMachine.sol`)。
- 設定のバッチで選べる操作は、宛先の登録と解除、関数の登録と解除の 4 つである (`GuardController.sol` の `_executeGuardConfigBatch`)。フックを設定する操作はない。
- 設定されたフックを実行のときに呼ぶ処理は、見当たらない。フックの一覧を読むのは `getHooks` だけである。実行のあとに呼ばれる `_postActionHook` は、中身のない `virtual` 関数である。
- フックを使うには、`Account` を継承した口座を自分で書き、`_postActionHook` を上書きしてデプロイすることになる。

上限は、支払いコントラクト (`Budget`) で持つことにしました。理由は次の 3 つです。

- 公式の `BasicFactory` で作る `BasicAccount` では、フックを設定できない。設定できたとしても、呼ばれる仕組みがない。
- 口座を自作すると、賞の条件にある「公式のデプロイアドレスを使う」と合わない恐れがある。募集文は口座の拡張を任意としているが、拡張した口座を公式のファクトリーで作る方法は見当たらない。
- コントラクトの上限なら、拒否はエラー名つきで、口座の記録 (FAILED) としてチェイン上に残る。

代わりに、上限を超えた `pay` でも外側の送信は成功し、中継のガスは使われます。

調査 B で残ったことは次のとおりです。

- B5 (拒否のエラー名) は、B2 の表の分だけ分かった。Bot とレシートの文言は決めていない。
- B6 と B7 は未着手である。
- 公式のテストネットでは、何も確かめていない。公式のデプロイで `REGISTER_FUNCTION` から B3 までが同じように通るかは、テストネットで最初に確かめる。
- 期間の合計上限は、`PaymentProbe` に入れていない。`Budget` で書く。

#### 設計のたたき台

B1 から B4 の結果 (2026-12-05) に合わせて直しました。B5 から B7 と、公式のテストネットでの確認の結果で変わる可能性があります。

- 支払いコントラクト (仮称 `Budget`) は、口座だけが呼べるようにする。`pay(merchant, amount, orderId)` は、登録済みの店、1 回あたりの上限、期間の合計上限を確かめる。`payLarge(merchant, amount, orderId)` は店だけを確かめ、金額の上限は確かめない。上限を `Budget` で持つのは、公式の口座ではフックを使えないためである (B4)。
- 口座では、`pay` と `payLarge` を `REGISTER_FUNCTION` で登録し、どちらの宛先も `Budget` だけにする。エージェントの鍵が盗まれても、ほかのコントラクトは呼べない (B2 の `TargetNotWhitelisted`)。
- `pay` が受け付ける操作は、`SIGN_META_REQUEST_AND_APPROVE` と `EXECUTE_META_REQUEST_AND_APPROVE` にする。agent が署名し、中継が送る。agent の鍵は ETH を持たなくてよい (B2)。
- `payLarge` が受け付ける操作からは、`SIGN_META_REQUEST_AND_APPROVE` を外す。これで、どの役割も保留を飛ばせない (B2 の `NotSupported` と `NoPermission`)。
- 上限を超える支払いは、`payLarge` の保留の依頼 (`executeWithTimeLock`) にする。ウォレットサービスは、送る前に `Budget` の上限を読み、超える支払いを保留に回す。持ち主が Bot で承認すると、持ち主の署名 (`SIGN_META_APPROVE`) を中継が送り、その場で決済される。取消も同じ形で、すぐに効く。1 日の保留時間を待つ必要はない (B3)。
- 保留の依頼は、中継が送る形を第一案にする。agent の鍵に ETH を持たせずに済むためである。この形では、依頼が agent から来たことを、ウォレットサービスのトークンでしか確かめられない。agent が自分で送る形も動くことは確かめてあり、持ち主が選べる (B3)。
- 役割は、持ち主、中継、agent (`AGENT_ROLE`)、承認 (`APPROVER_ROLE`) の 4 つにする。agent に与えるのは、`pay` の署名の権限と、agent が自分で保留を依頼する場合の `payLarge` の依頼の権限だけにする。承認、取消、ETH の送金 (`NATIVE_TRANSFER`) の権限は与えない (B1、B3)。
- 拒否には 2 つの形がある。宛先の登録や権限で止まると、外側の送信が revert する。`Budget` の検査で止まると、外側の送信は成功し、口座の記録が FAILED になる。ウォレットサービスは、どちらも拒否として扱い、Bot とレシートにエラー名を出す (B2)。
- 最初の買い物先は自前のデモの店にする。店は、チェイン上の支払いイベントと `orderId` で入金を確かめる。
- ウォレットサービスの API は、`GET /balance`、`POST /payments`、`GET /payments/:id`、`GET /receipts` を想定する。認証はエージェントごとのトークンで行う。
- 承認用の鍵は、Bot のサービスが持つ。チャットのボタンでは持ち主のウォレットで署名できないためである。この鍵は持ち主の鍵ではなく、承認と取消の署名だけを持つ `APPROVER_ROLE` の鍵にする。持ち主の鍵は、関数の登録、宛先の登録、役割の変更もできるためである。`APPROVER_ROLE` の鍵では、口座のルールを変えられない (B3 の `SignerNotAuthorized`)。持ち主の鍵は Bot に置かず、エージェントの鍵とも分ける。この制約は README に明記する。

#### タスク

1. 調査 B1 から B4 をローカルで済ませる。2026-12-05 に済んだ。
2. `Budget` コントラクトとテストを書く。
3. 口座の作成と 3 通りの結果を、ローカルで通すスクリプトを書く。
4. ウォレットサービス (HTTP API) とテストを書く。
5. Bot (承認、取消、通知) を作る。
6. デモの店を作る。
7. Muse から通す。つなぎ方は調査 A の結果に従う。
8. 公開テストネットで実行し、エクスプローラーのリンクを README に載せる。
9. README を 1 本の話に書き直す。`package.json` の名前と、テンプレートの説明を整理する。
10. 動画を撮り、`FEEDBACK.md` を更新し、フォームを出し、提出する。

1 から 6 と 9 は、持ち主の PC がなくても進められます。7 と 8 と 10 は、持ち主の作業が要ります。

#### 既存のものの扱い

- 流用するもの。`demo/bloxchain/governed.mjs` の口座の作成、宛先の登録、役割の付与、許可と拒否の実行、Sepolia 用の関数。`contracts/` の Foundry の構成。
- 主役から外すもの。TenkaCloud の検収 (`demo/tenkacloud/`)、週次レポートの画面 (`demo/web/`)、`contracts/src/VerifiedEscrow.sol`。削除するかどうかは提出前に決める。
- [PR 2](https://github.com/susumutomita/AgenticMarkets/pull/2) (TenkaCloud の検収と決済の接続) は未マージである。方針が固まるまでマージしない。

#### 持ち主の作業

- 調査 A と C。
- Bot のトークンの発行。
- テスト用ウォレット (持ち主、中継、エージェント) の用意と入金。
- 公開テストネットでの実行。
- 動画、フォーム、提出。

#### 未決事項

- Bot の場所。案は Telegram である。公開サーバーなしで、ボタンつきの Bot を動かせる。
- Muse に何を買わせるか。案は、夜間の定期作業で必要な有料 API を予算内で払い、上限を超えた分だけ Bot に承認依頼が届く場面である。
- 2 つ目の賞 (ENS か Tachi) を狙うか。ParticleCS の証拠がそろってから決める。
- 提出文の AI 利用の記載。これまでは ChatGPT、今回からは Claude も関わっている。`docs/submission-draft.md` を提出前に更新する。

#### 検証手順

- `make ci_local`
- `contracts/` で `forge test`
- ローカルの Anvil で、3 通りの結果を通すスクリプト
- ローカルの Anvil で、調査 B1 から B4 を再現するスクリプト (`make investigate_b`)
- ウォレットサービスの HTTP テスト
- 公開テストネットのエクスプローラーのリンク

#### 進捗ログ

- 2026-12-05: 既存の計画を見直し、Muse の予算口座へ方針を変える案をまとめた。`make ci_local`、`forge test` (4 件)、ローカルの Bloxchain 経路 (許可と拒否) が通ることを確認した。調査 A、B、C は未着手である。コードは変更していない。
- 2026-12-05: 調査 B の B1 から B4 を、macOS 上のローカルの Anvil で行った。4 つとも、`demo/bloxchain/investigate-b.mjs` (`make investigate_b`) で再現できる。B1、B2、B3 はできた。B3 の承認と取消は、時間を進めずにできた。時間を進めたのは、保留時間を待つ形の対照の 1 件だけである。B4 は、`BasicAccount` にフックを設定する関数がないため、上限を支払いコントラクトで持つと決めた。承認と取消だけを持つ `APPROVER_ROLE` も Anvil で確かめ、設計のたたき台で Bot の鍵をこの役割にした。調査用の `contracts/src/PaymentProbe.sol` とその forge のテストを足し、`governed.mjs` の補助関数を export した。公開ネットワークには何も送っていない。B5 は一部だけ分かり、B6、B7、C は未着手である。

---

### AI 時代のクリーンコード CI プラクティス反映（依存 lifecycle 監査・SHA ピン invariant・CI ミラー） - 2026-07-18

#### 目的

記事「clean-code-ci-for-ai-era」（zenn.dev/singularity）で扱う AI 時代のクリーンコード / CI プラクティスを本テンプレートに反映する。実行環境のネットワークポリシーで記事本文へ到達できなかったため、同じメンテナのリファレンス実装である TenkaCloud で確立済みのプラクティスとの差分を正として移植する。反映対象は、依存 lifecycle script の baseline 監査（audit_deps）、GitHub Actions の SHA ピン留めを機械強制する invariant、CI 完全ミラー（ci_local）、CI の concurrency / timeout 強化の 4 点。

#### 制約

- 作業順序はドキュメント更新、テスト先行、実装、CI 接続とする。
- 新 invariant は `docs/architecture/harness.md` と ADR-0007 を正本にする。
- jscpd による重複 baseline ratchet は新規依存の追加を伴うため、この PR ではフォローアップに切る。
- baseline (`scripts/audit-baseline.json`) の初回生成時は全 lifecycle script を目視レビューし、要約を PR 本文に書く。

#### タスク

1. harness.md、ADR-0007、AGENTS.md、README を先に更新する。
2. `scripts/audit-dependencies.ts` をテスト先行で追加し、baseline を生成する。ネストされた node_modules も再帰スキャンする。
3. harness に `INVARIANT_CI_ACTION_SHA_PINNED` をテスト先行で追加する。
4. Makefile に `audit_deps` / `ci_local` を追加し、ci.yml へ監査ステップ・concurrency・timeout を接続する。
5. 各ゲート（harness 全件、before-commit、ci_local、review、security-review、simplify）を通して PR を作成する。

#### 検証手順

- `bun test scripts/`
- `bun scripts/audit-dependencies.ts`
- `bun scripts/architecture-harness.ts --fail-on=error`
- `make before-commit`
- `make ci_local`

#### 進捗ログ

- 2026-07-18: ブランチ `claude/clean-code-ci-ai-practices-okoj4a` で作業開始。zenn.dev への到達がネットワークポリシーで拒否されたため、TenkaCloud の CI プラクティス（audit-deps / ci-local / SHA ピン運用）との差分分析で対象を確定。node_modules のネストにも lifecycle script 持ちパッケージが 6 件あることを確認し、監査スクリプトは再帰スキャンで設計。
- 2026-07-18: 初回実装で全ゲート緑、baseline 34 件（全 script 目視レビュー済み）を生成し PR 122 をドラフト作成。
- 2026-07-18: code-reviewer subagent の指摘を反映。(1) workspace 除外を name ベースから「リポジトリ内実体への symlink」の path 判定へ変更（name 偽装による監査回避の穴を閉鎖）、(2) baseline の shape 検証を追加し、破損は missing と区別して baseline-corrupt で fail（無レビュー再生成への誘導を防止）、(3) `uses :` 表記の bypass を regex 修正で閉鎖、(4) diff を双方向化（hook 縮小・パッケージ消滅も fail、stale 承認の再利用経路を閉鎖）、(5) cancel-in-progress を main 以外に限定、(6) 異常系・CLI 経路のテストと symlink ループ防御を追加、(7) docs の表記齟齬を同期。

#### 振り返り

- **問題**: `make before-commit` が緑でも CI と同じ検査が通る保証が無く、CI の Action ピン留めと依存 lifecycle の攻撃面はレビュー頼みだった。
- **根本原因**: CI にしか無いゲートのローカルミラーが定義されておらず、サプライチェーン防御の第 3 層（攻撃面の snapshot 監査）が未実装だった。
- **予防策**: `make ci_local` を CI の正本順序に同期させ、攻撃面は baseline 監査と harness invariant の機械強制へ寄せた。baseline / ピン更新は目視レビューと PR 本文への理由記載を必須にした。

---

### 公開品質ガードと blindspot pass - 2026-07-04

#### 目的

Issue 112 と Issue 120 を実装し、テンプレートから生成したプロジェクトに
公開前チェック、機械検査、PR / CI 導線、未知を証拠付きで探索する
review-only スキルを標準搭載する。

#### 制約

- 作業順序は docs 更新、harness の責務整理、テスト、機能実装とする。
- 新 invariant は `docs/architecture/harness.md` と ADR-0006 を正本にする。
- 自動検出が不確実な項目は error にせず、人間向けチェックリストに残す。
- 既存の未コミット `package.json` 変更を保持する。
- `.claude/` を変更するため、通常ゲートに加えて skill-audit を通す。

#### タスク

1. 設計、ADR、harness 正本を先に更新する。
2. architecture harness に `pre-release` ルールグループを追加する。
3. 公開品質ルールをテスト先行で追加する。
4. チェックリスト、PR テンプレート、CI、README、package script を接続する。
5. `blindspot-pass` スキル、fixture、実行例、skills index を追加する。
6. architecture harness、before-commit、skill-audit、review、
   security-review、simplify の各ゲートを通す。

#### 検証手順

- `bun test scripts/`
- `bun run check:pre-release`
- `bun scripts/architecture-harness.ts --fail-on=warning`
- `make before-commit`
- `.claude/skills/skill-audit/SKILL.md` の Quick Workflow

#### 進捗ログ

- 2026-07-04: 設計と ADR-0006 を先に追加し、専用スキャナではなく既存 harness の
  rule group として公開品質検査を統合した。
- 2026-07-04: 7 invariant、`--pre-release`、複数行 JSX / 動的属性、
  ローカル worktree 除外をテスト先行で実装した。68 tests が Green。
- 2026-07-04: 5 チェックリスト、PR テンプレート、GitHub Actions、
  init-project、README、package command を接続した。
- 2026-07-04: review-only の `blindspot-pass` と fixture / 実行例を追加した。
  skill-audit の機械検査と目視レビューは指摘なし。
- 2026-07-04: 全 harness、公開品質検査、変更対象の Biome / textlint、
  `git diff --check` は Green。開始時から存在した未コミットの
  `package.json` 変更が textlint を過去の immutable ADR まで拡張し、
  既存文書 60 件で `make before-commit` を停止させるため、このユーザー変更は
  上書きせず判断待ちとした。
- 2026-07-04: workspace は未生成のため、ルートの typecheck / test / build は
  `No packages matched the filter` となる。harness の 68 tests は個別に完了した。

#### 振り返り

- 高シグナルな構文検査と、人間が実行経路や運用環境を判断するチェックを分離した。
- 通常 harness と公開前専用 command が同じ rule 実装を使うため、判定差分を作らない。
- 動的 `rel` の安全性は断定せず warning とし、fail-open を避けた。

---

### 品質ファースト化（MVP・三流コードの再発防止） - 2026-06-13

#### 目的

「すぐ MVP・手抜きの三流コードを生成してしまう」問題を、根本原因分析にもとづいて構造的に止める。MVP は完了条件ではない。シンプルさとは思いつきのハリボテではなく、考え抜いた最高の構成が結果としてシンプルに見えることである、という原則をテンプレートに固定する。プロのエンジニアが初回からそのまま使える品質を既定にする。

#### 根本原因（なぜ三流コードが出るか）

1. 「動く」が完了条件になっている（機能の合格ラインを品質の合格ラインと取り違える）。
2. 「プロ品質」の操作的定義が無い（狙えない的は当たらない）。TDD/No-Mock/カバレッジは必要だが浅い設計でも満たせる。
3. コード前に「考え抜く」設計ゲートが無い。最初に動いた構造がそのまま出荷される＝ハリボテの発生機序。
4. 早期収束。first-working で止まり「最善か、最初に動いただけか」を問い直さない。
5. 検証が機能のみ（lint/型/test/CI は通るが、TODO・as any・空 catch・浅い設計は素通り）。
6. 品質基準が書いている最中のコンテキストに無い。
7. 「シンプル」を「小さく速く」と誤読する。本質的シンプルさと手抜きを区別する記述が無い。

#### 制約

- 作業順序: ドキュメント更新 → リファクタリング → 機能追加。
- invariant の追加は `docs/architecture/harness.md` への明文化と ADR を伴う。検出ロジックには `scripts/architecture-harness.test.ts` のテストを添える。
- biome.json の編集は「問題を黙らせる」用途ではなく「品質バーを上げる」用途のみ（ユーザー承認済み）。
- ゲート（architecture-harness → make before-commit → /review → /security-review → /simplify）を全て Green にするまで未完了。`.claude/` を変更するので `/skill-audit` も通す。

#### タスク

1. `docs/architecture/quality-bar.md`（品質基準 = Definition of Done の正本）を新設。
2. `docs/adr/0003-quality-first-no-mvp.md` で根本原因分析と 3 層強制の判断を記録。
3. `scripts/architecture-harness.ts` に anti-MVP invariant 2 件（プレースホルダ/手抜きシグナル・型エスケープハッチ）を追加 + テスト。
4. `docs/architecture/harness.md` に新 invariant と DoD・Banned Assumptions を明文化。
5. biome.json を最大強度に（no-explicit-any・複雑度・未使用検出等）。bunfig.toml に coverage 100% 閾値。
6. `.claude/rules/quality-bar.md`（path-scoped）で書いている最中に品質基準を読み込ませる。
7. `/feature` に設計フェーズ（独立設計ドキュメント + 代替案比較）を追加、Developer 役を品質基準準拠に。
8. CLAUDE.md / AGENTS.md / README / init-project を同期。
9. ゲート実行 → PR。

#### 検証手順

- `bun scripts/architecture-harness.ts --fail-on=warning` で全件スキャンが Green。
- 故意に TODO / `as any` / 空 catch を含む一時ファイルで新 invariant が error を出すことをテストで確認（`bun test scripts/`）。
- `make before-commit` が Green。biome の新ルールでリポジトリ既存コードが落ちないことを確認（落ちたらコードを直す）。
- CI Green。

#### 進捗ログ

- 2026-06-13: ブランチ `chore/quality-first-no-mvp` 作成。全ファイル精読のうえ根本原因 7 件を特定。最大強度・独立設計ドキュメント方針でユーザー承認。
- 2026-06-13: 「今の AI には長さより軽さ」というユーザー指針を受け、設計方針を「重さは機械（harness/Biome/coverage）に寄せ、AI が読む文章は極限まで蒸留」に転換。初稿の 120 行 quality-bar.md を 30 行に削減。
- 2026-06-13: 実装完了。quality-bar.md / ADR-0003 新設。harness に `INVARIANT_NO_MVP_PLACEHOLDER` `INVARIANT_NO_TYPE_ESCAPE_HATCH` を追加（自己検出を断片組み立てで回避）+ テスト 12 件（計 43 pass）。bunfig に coverage 100% 閾値。path-scoped rule・/feature 設計フェーズ・CLAUDE/AGENTS/README 同期。biome 厳格化で露見した `INVARIANT_NO_GIT_DEPENDENCY` の複雑度超過を単一責務リファクタで解消（設定を緩めずコードを直す）。`make before-commit` Green、提案 biome 設定でも lint 0 error を確認。

- 2026-06-14: レビュー指摘を反映。さらに「linter で取れるものは linter で取れ」という指針を受け、Biome の AST ルール（`noEmptyBlockStatements` で空 catch、`noExplicitAny` で any、`noTsIgnore` で @ts-ignore）に役割を移譲。harness の手書き正規表現は linter に対応ルールが無いもの（作業中マーカー・未実装 throw・`as unknown as`・nocheck/expect-error）だけに縮小。テスト・docs・ADR を分担に合わせて同期。

#### 振り返り

- **問題**: 機能的に「動く」ことだけを完了条件にすると、設計・型・異常系・完成度が落ち、MVP・三流コードになる。これは速度ではなく「測っていないものは強制されない」「考え抜くゲートが無い」「品質の的が定義されていない」という構造の問題。
- **根本原因**: 上記 7 件（Plan の根本原因セクション / ADR-0003）。要約すると、完了の定義が機能止まりで、品質が機械でも文章でも担保されておらず、設計を考え抜く契機が flow に無かった。
- **予防策**: Definition of Done を 1 つ定義し、書く前（設計ゲート・原則）/ 書く中（path-scoped rule）/ 書いた後（harness invariant・Biome・coverage）の 3 層で強制。重さは機械に寄せ、AI が読む文章は蒸留して軽く保つ。緩和には ADR を要する。
- **残作業**: biome.json はフックで保護されており未適用。提案差分をユーザー承認のうえ適用する（フォローアップ）。`/skill-audit` `/review` `/security-review` `/simplify` は PR 前ゲートとして実行する。

---

### Claude Code ハーネス近代化（最新モデル・最新プラクティス対応） - 2026-06-10

#### 目的

既存テンプレートを最新の Claude Code プラクティスに合わせて作り直す。参考: [nvidia/skillspector](https://github.com/nvidia/skillspector)（スキルのセキュリティ検査）と [SnailSploit/claude-red](https://github.com/SnailSploit/claude-red)（スキル集の構成）。スキル・フック自体が攻撃面になる時代に合わせ、ハーネスにスキル監査の invariant を足し、スキルの書き方を最新仕様に揃える。

#### 制約

- 作業順序: ドキュメント更新 → リファクタリング → 機能追加。
- invariant の追加は `docs/architecture/harness.md` への明文化と ADR を伴う。
- 設定ファイル（biome.json 等）は直接編集しない。
- ゲート（architecture-harness → make before-commit → /review → /security-review → /simplify）を全て Green にするまで未完了。

#### タスク

1. docs 更新 — `harness.md` の `INVARIANT_SUPPLY_CHAIN_CONFIG_PRESENT` が `.npmrc` 前提のまま（PR #104 で削除済み）の stale 記述を修正。スキル監査 invariant の ADR-0002 を作成。
2. `scripts/architecture-harness.ts` にスキル監査 invariant を追加（SKILL.md frontmatter 検証、prompt injection・危険パターン検出）+ テスト。
3. 既存スキルの frontmatter を最新プラクティス（リサーチ結果に基づく）に更新。
4. `/skill-audit` スキルを追加。
5. README / CLAUDE.md / AGENTS.md を同期（最新モデル指針を含む）。
6. ゲート実行 → PR。

#### 検証手順

- `bun scripts/architecture-harness.ts --fail-on=warning` で全件スキャンが Green。
- 故意に injection パターンを含むスキルを置いた一時ファイルで新 invariant が error を出すことをテストで確認（`bun test`）。
- `make before-commit` が Green。
- CI Green。

#### 進捗ログ

- 2026-06-10: ブランチ `chore/modernize-claude-harness` 作成。skillspector / claude-red のリサーチをバックグラウンドで開始。harness.md の stale な `.npmrc` 記述を発見。
- 2026-06-10: docs 更新完了（harness.md 修正 + ADR-0002 + スキル invariant 3 件の明文化）。
- 2026-06-10: `scripts/architecture-harness.ts` にスキル invariant 3 件を実装、`scripts/architecture-harness.test.ts` で 24 テスト Green。`make harness_test` を before-commit ゲートに追加。
- 2026-06-10: `.claude/scripts/check-test-style.sh` の日本語検出が macOS (BSD grep / bash 3.2) で常に誤検知するバグを修正。
- 2026-06-10: スキル frontmatter を最新仕様に更新（argument-hint / allowed-tools / disable-model-invocation）。`/skill-audit` スキル追加。CLAUDE.md を `@AGENTS.md` import 方式に再構成、`.claude/rules/skill-authoring.md` (path-scoped rule) 追加、README 同期。
- 2026-06-10: settings.json への permissions.allow 追加は権限分類器に拒否されたためフォローアップ化（ユーザー判断事項）。フォローアップ 3 件記録。
- 2026-06-10: /review 指摘を反映 — `--skills-only` モード追加（pre-install 検査がリポジトリ前提で必ず失敗する問題の解消）、EXFIL 検出強化（`sh -c "$(curl ...)"` / `| sudo sh`）、ZWNJ/ZWJ を warning に分離。/security-review は指摘 0 件。
- 2026-06-10: /simplify 指摘を反映 — `standalone` フィールドで rule タグ化（id プレフィックス依存を解消）、隠し指示検出をテーブル化し `.claude` 配下全ファイルへ拡張、EXFIL スコープに settings.json 追加、`parseFrontmatter` を `Bun.YAML.parse` に置換、CLAUDE.md 禁止事項の重複を AGENTS.md 参照に一本化、テストの一時ディレクトリ掃除。最終 31 テスト Green、全ゲート Green。

#### 振り返り

- **問題**: harness.md の `INVARIANT_SUPPLY_CHAIN_CONFIG_PRESENT` 記述が PR #104 の `.npmrc` 削除に追随しておらず stale だった。`.claude/scripts/check-test-style.sh` の日本語検出は macOS で常に誤検知していた。
- **根本原因**: 実装と正本ドキュメントの同期を機械検証する仕組みが invariant 本文には無い。hook スクリプトは GNU 前提で書かれ、BSD 環境でテストされていなかった。
- **予防策**: スキル・フックを harness の検査対象に含めた（本 PR の invariant 3 件）。hook スクリプトの環境差異はポータブルな構文（C ロケール + POSIX 文字クラス）に寄せた。description 等の宣言と実装の整合は `/skill-audit` のチェックリストでレビュー時に確認する。
