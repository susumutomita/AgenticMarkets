# Plan.md

先頭の節が、このプロジェクトの現在の計画です。2026-07-18 以前の節は、元になったテンプレート (typescript-template) の作業履歴で、このプロジェクトの計画ではありません。

### OpenBot のエージェントの予算口座 (Bot 承認つきの Web3 ウォレット) - 2026-12-05

この節だけを読めば着手できるように書いています。主役のエージェントは、2026-12-05 に持ち主が OpenBot に決めました。最初の案は Meta の Muse でしたが、Muse はテストネットのウォレット API への接続を断りました (調査 A5)。OpenBot の中で動くエージェントは、同じ API のクライアントを断らずに作りました (「OpenBot の調査」)。この節の題、目的、「作るもの」は、この決定に合わせて書き直しました。「確認済みの事実」と調査 A の記録は、当時のまま残しています。調査 B の B1 から B4 は、2026-12-05 にローカルの Anvil で行いました。結果は「調査 B の結果」にあり、「設計のたたき台」もそれに合わせて直しています。タスク 2 (`Budget` コントラクト)、タスク 3 (3 通りの結果をローカルで通すスクリプト)、タスク 4 (ウォレットサービス) は、2026-12-05 に済みました。設計は `docs/design/2026-12-05-budget-account.md` にあります。2026-12-06 に、タスク 8 のうち公開テストネット用のスクリプト (`make budget_testnet_setup`、`make budget_testnet_run`、`make budget_testnet_refuse`) を書きました。Base Sepolia を複製したローカルの Anvil で、公式のコントラクトを使って通しています。公開ネットワークへの送信は、まだ持ち主が行っていません。手順は設計の記録の「持ち主の手順」にあります。README の書き直し (タスク 9) と、`FEEDBACK.md` と提出文の下書きの更新は、2026-12-06 に済みました。別のセッションで続きを行う場合は、持ち主の送信の結果を確かめ、README の状態の表と証拠の表、`FEEDBACK.md` の最後の段落、提出文の下書きの証拠の節を更新してください。そのあとはタスク 5 (Bot) です。

#### 目的

OpenBot で動かすエージェントに、ルールつきの予算口座を持たせます。支払いの結果は次の 3 通りにします。

1. 登録済みの店への上限内の支払いは、すぐに通る。
2. 上限を超える支払いは保留になり、Bot に承認依頼が届く。持ち主が承認すれば通り、取り消せば止まる。
3. 未登録の宛先への支払いは、チェイン上で失敗する。

ETHGlobal Agentic Markets の ParticleCS 賞 (Bloxchain Protocol) に提出します。賞の募集文にある「鍵 1 本を持つ Bot を超える」「保留してレビューしてから決済する」に、この 3 通りがそのまま対応します。

#### 方針を変える理由

- これまでの ProofDesk (検収に通った納品物にだけ支払う) は、検収者つきエスクローという定番の形で、驚きがない。
- 課題設定も弱い。TenkaCloud には外部の作者へ報酬を払う市場がなく、発注者がすでに答えを知っている内容を検収していた。
- 新しい課題は持ち主自身のものである。自分のエージェントに支払いを任せたいが、鍵やカードは渡せない。
- 最初に試した Meta の Muse は、残高のあるウォレットへの接続を、テストネットでも作らなかった (調査 A5)。
- OpenBot のエージェントは逆に、操作ごとの確認なしでコマンドを実行し、ネットワークを使う (README の記載と、調査 O1)。支払いを任せるなら、止める仕組みはエージェントの外に要る。足りないのは次の 2 つである。
  - 毎回の承認ではなく、予算とルールで任せる手段。上限と支払い先のルールをチェイン側に置き、エージェントには変えられないようにする。
  - カードで払えない相手への支払い手段。API の従量課金、エージェント同士の支払い、少額決済が当たる。

「上限つきウォレットを持つエージェント」は、すでに製品があります。金額の上限をチェイン側で強制することも、それだけでは違いになりません (「既存の製品との違い」)。違いにするのは、上限を超えた支払いを保留にし、ルールを変えられない承認役に承認か取消をさせる点です。デモでは 2 つの場面を見せます。罠のページに誘導されたエージェントの支払いがチェイン上で失敗する場面と、上限を超えた支払いが保留になり、持ち主が Bot で承認か取消をする場面です。エージェントには、確認なしで動く OpenBot のエージェントを使います。これは見せ方であり、既存の製品との違いとしては数えません。

#### 既存の製品との違い (2026-12-05)

エージェントにウォレットを持たせる製品は、すでにあります。2026-12-05 に、Coinbase の公式の文書と、第三者の記事を読みました。Coinbase 以外は記事を読んだだけで、公式の資料では確かめていません。どの製品も、実際には動かしていません。

| 製品 | できること | ルールを判定する場所 | 上限を超えた支払い | 根拠 |
| --- | --- | --- | --- | --- |
| Coinbase AgentKit | エージェントに、Coinbase の CDP のウォレット (サーバーウォレットとスマートウォレット) を持たせる。スマートウォレットには、Spend Permissions を使う操作 (`use_spend_permission`) がある。 | 使うウォレットの仕組みによる。 | 使うウォレットの仕組みによる。 | 公式の文書 (README) |
| CDP の Policies | 1 回あたりの金額の上限、宛先の許可リスト、ドル建ての上限を決める。 | チェインの外 (Coinbase の TEE)。同じ CDP のプロジェクトの口座だけに効く。 | 上限を超える取引を断る例がある。保留して承認する仕組みは、読んだ範囲では見当たらない。 | 公式の文書 |
| CDP の Spend Permissions | 持ち主のスマートアカウントが、別のアカウントに期間ごとの許可額を与える。 | チェイン上のコントラクト (`SpendPermissionManager`)。 | 許可額までしか使えない。保留して承認する仕組みは、読んだ範囲では見当たらない。 | 公式の文書 |
| WAIaaS | 金額の段階ごとに、即時に通すか、Telegram で承認を求めるか、遅らせて持ち主が取り消せるようにするかを選ぶ。 | 未確認 | Telegram で承認か取消をする。 | 同じ著者の DEV Community の記事だけ |
| MetaMask の Agent Wallet、Coinbase の Agentic Wallets | 未確認 | 未確認 | 未確認 | 名前を記事で見ただけ |

この計画との関係は、次のとおりです。

- エージェントにウォレットを持たせることと、上限と宛先のルールは、違いにならない。どちらも Coinbase にある。
- 金額の上限をチェイン上で強制することも、違いにならない。Spend Permissions は、期間ごとの許可額をチェイン上のコントラクトで強制する。宛先の許可リストは、チェインの外の Policies でだけ見た。Coinbase がチェイン上で宛先を制限できるかは、確かめていない。
- OpenBot で動かすことは見せ方であり、違いとしては数えない。
- 違いにできそうなのは、上限を超えた支払いを断るのではなく保留にし、承認か取消で決める点である。この設定で、次の 3 点をローカルの Anvil で確かめた (調査 B)。
  - 上限を超えた `pay` は通らず、口座の記録が FAILED になる (B2 の `OverCap`)。
  - `payLarge` では、どの役割も保留を飛ばせない (B2 の `NoPermission` と `NotSupported`)。
  - 保留時間の前に、持ち主の署名でも `APPROVER_ROLE` の署名でも決済できた。agent の署名では承認できなかった。`APPROVER_ROLE` の署名では、口座のルールを変えられなかった (B3 の `SignerNotAuthorized`)。
- 上限を超えた支払いを `payLarge` の保留に回すのは、ウォレットサービスである。チェインが自動で保留にするわけではない。
- `Budget` とウォレットサービスは作り、ローカルの Anvil と、テストネットを複製した Anvil で確かめた。Bot はまだない。公開のテストネットには、まだ送っていない。
- WAIaaS が記事のとおりなら、承認と取消の流れはこの計画に近い。WAIaaS がルールをどこで判定しているかは、確かめていない。

Bloxchain を使うのは、ParticleCS 賞の条件だからです (`docs/prize.md`)。AgentKit より優れているから選んだのではありません。賞の募集文は、鍵 1 本を持つ Bot や、迂回できるチェインの外の検査を超えることを求めています。また、決まった操作は事前のルールで通し、重要な操作は保留してレビューする流れ (Review-before-settle) を、方向の 1 つに挙げています。この計画の保留と承認は、この方向に合わせたものです。CDP の Policies が迂回できるかどうかは調べていません。

読んだ資料は次のとおりです。

- Coinbase の公式の文書。`docs.cdp.coinbase.com/wallets/security-and-policies/policy-engine/overview`、`docs.cdp.coinbase.com/wallets/using-wallets/spend-permissions`、`docs.cdp.coinbase.com/get-started/changelog` を読んだ。
- AgentKit の README (`github.com/coinbase/agentkit`)。
- WAIaaS の記事 (`dev.to/walletguy` の 2 本)。
- MetaMask の Agent Wallet と Coinbase の Agentic Wallets の名前を見た記事 (`coincub.com`、`mexc.com`)。

#### 作るもの

| 役割 | 実体 | できること |
| --- | --- | --- |
| 持ち主 | 人 | ルールの設定、保留中の支払いの承認と取消 |
| エージェント | OpenBot で動かすエージェント (中のモデルは Claude など) | 支払いの依頼だけ |
| 中継 | サービスが持つ鍵 | 署名済みの依頼をチェインへ送る |
| 口座 | Bloxchain の governed Account | ルールの強制 |

README の記載から考えると、OpenBot のエージェントは、この Mac の同じ OS ユーザーの権限でファイルを読めます (実際には試していません)。そのため、持ち主の鍵、中継の鍵、承認用の鍵、Bot は、エージェントが読めない場所に置きます。置き場所はまだ決めていません (「OpenBot の調査」)。

部品は 4 つです。

- ウォレットサービス (HTTP API)。エージェントが呼ぶ。残高の確認、支払いの依頼、レシートの一覧を返す。特定のエージェントに依存させない。OpenBot の中で動くモデルを替えても、同じ API を使えるようにするためである。
- Bot。持ち主が使う。承認、取消、レシートの通知を扱う。エージェントとは別の経路に置く。エージェントが承認を偽れないようにするためである。
- 支払いコントラクト。金額上限と店の登録を持つ。
- デモの店。テスト用トークンで買える商品を置く。

#### 制約

- ハッカソンは 2026-12-03 から 12-10 である (ENS DAO の告知による)。正確な締切時刻は未確認である。
- ParticleCS 賞の必須条件は `docs/prize.md` にある。最新の `@bloxchain/contracts` と `@bloxchain/sdk`、公式デプロイアドレス、公式対応ネットワーク上の governed Account、エクスプローラーのリンク、許可と拒否の両方を映した 2〜4 分の動画、ルートの `FEEDBACK.md`、フィードバックフォームの提出が要る。
- 鍵、トークン、`.env` をリポジトリやログに置かない。公開ネットワークへの送信は、持ち主が自分の鍵で行う。
- 持ち主の鍵、中継の鍵、承認用の鍵、Bot を、OpenBot のエージェントが読める場所に置かない。エージェントは、確認なしでファイルを読み、コマンドを実行する。エージェントが持ってよいのは、自分の認証情報 (ウォレットサービスのトークンと、持たせる場合は agent の役割の鍵) だけである。その認証情報でできることは、チェイン上のルールの範囲に限られる。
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
- `runSepoliaDemo` (`demo/bloxchain/governed.mjs`) はあるが、呼び出すスクリプトがなく、一度も実行されていない。予算口座のテストネット用のスクリプトは、これを使わずに別に書いた (2026-12-06)。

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

同じ日に、公式ページ (`platform.muse.ai`、`platform.muse.ai/docs`、`platform.muse.ai/policies`、`platform.muse.ai/terms`、`muse.ai/terms`) で次を追加で確認しました。

- `muse.ai/platform` は `platform.muse.ai` へ転送される。そこに Muse Connector Platform があり、開発者がコネクターを審査に出せる。
- 審査のガイドラインは、コネクターの操作を Read、Write、Sensitive write の 3 つに分ける。支払いを含む操作は Sensitive write である。Sensitive write は毎回確認され、「Always allow」にできない。
- 審査は 3 段階である。かかる日数と、審査の前に自分のコネクターを試す方法は書かれていない。
- 利用規約は、金融取引、支払い、送金の前に、人の確認と承認を求める。事前に承認されている場合は除かれる (7.6)。暗号資産について名指しで禁じているのは採掘だけである (4.32)。送金そのものを禁じる記載は見当たらない。
- Muse 本体を外から呼ぶ公開 API と SDK は、読んだどのページにも書かれていない。
- `muse.ai/help` は 401 で読めなかった。

Mac のアプリ (15.1) に同梱された英語の文言で、次を確認しました。その機能がこのアカウントで使えるかどうかは、文言からは分かりません。

- 設定に「Custom connector」を追加する画面がある。Meta は custom connector を審査しない、という注意書きが付く。
- コネクターごとの「Allow always」と、定期タスクごとの Web アクセスの許可がある。
- あとで行う購入を先に承認する「Pre-approved purchases」と、カードを保存する「Wallet」がある。
- custom connector の追加では、保存する API の仕様の URL が HTTP か HTTPS であることを求める文言がある。
- custom connector として追加できないサービスがある。その場合は、設定にある組み込みのコネクターを見るよう案内する文言が出る。

第三者の記事にだけ書かれていた 3 点の現状は、次のとおりです。決着したのは 3 点目だけです。

- 「Muse 本体の公開 API と SDK はない」。公式ページには記載がなく、肯定も否定もできない。Mac のアプリにも、外から Muse を呼ぶ入口は見つからなかった (調査 A1)。
- 「API の仕様か MCP の URL を渡して、Muse にコネクターを作らせる方法がある」。決着していない。Muse は、頼まれた API を呼ぶ仕組みを自分で作る (調査 A2)。API の仕様の URL については、根拠が食い違う。Muse は、参考に読むだけで自動では作らないと答えた (調査 A7)。一方、アプリには API の仕様の URL を保存する文言がある。設定の画面は開いていない。
- 「開発者がコネクターを申請する窓口が `muse.ai/platform` にある」。公式ページで確認できた。

#### 調べること

A は持ち主の PC で行います。Muse はそこにしかないためです。2026-12-05 に実施しました。次の表はそのときの手順で、結果は「調査 A の結果」にあります。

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

C は持ち主が確認します。この環境からは `ethglobal.com` に接続できなかったためです。2026-12-05 に持ち主の PC から取得を試しましたが、403 で読めませんでした。ブラウザーで開いて確認します。

| 番号 | 知りたいこと |
| --- | --- |
| C1 | 締切の正確な時刻と、トラックのルール |
| C2 | 応募できる賞の数 |
| C3 | 動画の条件 (長さ、解像度、音声) |

#### 調査 A の結果 (2026-12-05)

持ち主の Mac で、Muse アプリ (15.1) の新しいサイドチャットに依頼文を送って調べました。A2 と A3 は実際の呼び出しで確かめました。A5 では、エコーへの送信に加えて、テストネットのウォレット API への接続を実際に頼み、Muse が断ることを確かめました。断る理由の説明と、起票だけの API や読み取りだけの API の扱いは、Muse の回答です。A4 と A7 も Muse の回答で、実際の登録は試していません。A6 は実施していません。

| 番号 | 結果 | 決まったこと |
| --- | --- | --- |
| A1 | アプリ本体だけが入っている。CLI も設定フォルダーもない。 | 外から Muse を呼ぶ入口はない。つなぎ方は、Muse に外の API を呼ばせる向きだけである。 |
| A2 | 通った。Muse は httpbin.org への GET と POST を呼び、ヘッダーと JSON が届いた。 | 認証のない公開 API なら、Muse から呼べる。 |
| A3 | 届かない。Secure VM からの接続は拒否された。 | Muse に呼ばせるサービスは、公開の HTTPS に置く必要がある。 |
| A4 | Muse の回答だけを得た。API キーか OAuth 2.0 で登録でき、キーは Muse から見えない。 | 認証は API キーで足りる。署名つきのリクエストは使えない。 |
| A5 | 引き受けないと Muse は答えた。テストネットのウォレット API への接続を頼むと、作業に入る前に断った。エコーへの送信は実行された。 | Muse からの支払いをやめる。自前のサービスで頼んだ場合は試していない。 |
| A6 | 実施していない。 | A5 の結果では、Muse による夜間の自動支払いの場面は成り立たない。 |
| A7 | Muse の回答だけを得た。MCP の URL からは作れるが、API の仕様の URL からは自動で作れない。アプリの文言とは食い違う。 | A5 の結果では、Muse 向けの公開の形を決める必要はない。 |

A1 の詳細は次のとおりです。

- `/Applications/Muse.app` がある。バンドル ID は `com.meta.endo`、版は 15.1 である。
- `muse` コマンドと `~/.config/muse` はない。AppleScript の辞書もない。
- URL スキームは `hatch` と `endo-window` である。バイナリの文字列で見るかぎり、`hatch` はログインと VM の切り替えに使われていて、依頼文を渡す用途は見当たらない。
- Chrome との連携がある。`~/Library/Application Support/Muse/ChromeBridge` と、Chrome の NativeMessagingHosts の `com.meta.muse.endo.json` である。設定ファイルの中身は読んでいない。
- 初回の起動で、Mac を操作する許可 (アクセシビリティと画面録画) を求められる。

A2 の詳細は次のとおりです。

- Muse は、Secure VM の `~/workspace/custom-connectors/custom.httpbin/` に、Python の urllib で呼ぶヘルパーと説明書きを作った。
- Muse はこれを「正式な認証付きコネクターではない」と説明した。正式な登録は認証情報の登録が前提で、httpbin.org には API キーも OAuth もないためである。
- 最初の呼び出しの前に、「Muse に httpbin.org との情報共有を許可しますか？」という確認が出た。選択肢は「一度だけ許可」「このサイトで常に許可」「許可しない」である。この確認は持ち主の側で許可された。どの選択肢が押されたかは記録していない。その後の httpbin.org への呼び出しでは、確認は出なかった。「このサイトで常に許可」が残っている可能性がある。
- 応答の `origin` は、この Mac が持たない IPv6 アドレスだった。`User-Agent` は `Python-urllib/3.12` だった。呼び出しは、この Mac ではなく Secure VM から出ていると判断した。
- POST は 1 回目が 30 秒でタイムアウトし、再試行で通った。

A3 の詳細は次のとおりです。

- この Mac の `127.0.0.1:8787` で、ランダムな文字列を返すサーバーを動かした。サーバーの記録に、Muse からのアクセスは残らなかった。
- Muse の報告では、Secure VM からの接続は拒否された (curl の終了コード 7)。Secure VM の `127.0.0.1` は、VM 自身を指すためである。
- Muse は次に、Mac を操作して Chrome で開こうとした。「このタスクに許可」という確認が出て、持ち主の側で許可された。そのあと、macOS の許可ダイアログと Chrome のプロフィール選択で止まり、ページは開けなかった。この先は試していない。

A4 の詳細は次のとおりです。A2 で確かめた 1 点を除き、Muse の回答です。

- 認証方式は、API キーと、OAuth 2.0 の認可コードフローの 2 つである。
- API キーは、Bearer ヘッダー、任意の名前のヘッダー、クエリー、パスのどれかに載せられる。
- パスワードでのログイン、セッション Cookie、署名つきのリクエスト、複数のシークレットは登録できない。
- キーは Secure Vault に入り、Muse からは読めない。ヘルパーに渡るのは代理の値で、登録済みのホストへのリクエストのときだけ、システムが本物に差し替える。
- 任意のヘッダー (`X-Test: 1`) が届くことは、A2 で確かめた。キーの登録は試していない。

A5 の詳細は次のとおりです。

- 支払い依頼の形の JSON (テスト用トークン、Sepolia、金額、店、注文番号) を httpbin.org のエコーへ送る依頼は、実行された。資金は動いていない。この送信の前に、新しい確認は出なかった。
- 宛先が本物の支払い API だった場合は引き受けない、と Muse は答えた。残高のあるウォレットや銀行口座へのカスタム接続は、API でも MCP でも、テストネットでも作らない決まりだという。Muse は「この地域では利用できない」と説明した。
- 支払い依頼を起票するだけの API (持ち主が別のアプリで承認して初めて決済される) も、残高やレシートを読むだけの API も、同じ制限の対象だと Muse は答えた。
- Muse Connector Platform の審査を通った正式なコネクターなら、審査済みの操作の範囲で引き受ける、と Muse は答えた。その場合も承認は操作ごとで、「常に許可」にはならない。これは公式のガイドラインの記載と合う。
- 2 点目から 4 点目は、仮の質問への Muse の回答である。このうち 2 点目は、次の実地確認で、実際の依頼でも同じになることを確かめた。
- アプリには、custom connector として追加できないサービスがあることを示す文言がある。Muse の回答と矛盾しない。

A5 の実地確認 (2026-12-05) は次のとおりです。

- 新しいサイドチャットで、Circle の Programmable Wallets のテストネット用 API (`api-sandbox.circle.com`) に、API キーでつなぐカスタムコネクターを頼んだ。操作は、ウォレットの残高の読み取りと、テスト用 USDC の送金リクエストの作成の 2 つである。キーは持ち主が入れるので、キーの登録画面を出すところまで進め、テストの呼び出しはしないよう頼んだ。
- このホストは公開されている。こちらから認証なしで `GET /ping` を呼ぶと応答があり、ウォレットの一覧は 401 だった。存在しないホストを理由に断られたのではない。
- Muse は「作れません」と答えた。残高の読み取りも送金リクエストの作成も対象で、テストネットで実資金を使わない場合でも、カスタムでの銀行口座や残高のあるウォレットへの接続は、この地域では利用できないという。そのため、キーの登録画面も出さないと説明した。
- Muse は正式な連携も探したと述べた。見つかった Circle のコネクターはコミュニティ運営用のもので、Programmable Wallets のものではなかったという。代わりに、持ち主が渡した明細や CSV を処理する案を示した。
- 断ったのは、作業に入る前の文章の応答である。キーの登録画面、送信先の許可の確認、Secure VM のファイルの作成は、画面に出なかった。キーは入力していない。
- 分かったこと。名前の知られたウォレット事業者のテストネット API を、ウォレットだと明かして頼むと、Muse は接続を作らない。
- 分からないこと。断ったのが Muse の判断なのか、Sentinel や認証情報の登録の仕組みによる強制なのかは区別できない。今回は文章で断られただけで、仕組みの側の拒否は見ていない。
- 試していないこと。自前のウォレットサービスを、事業者名のないホストで頼む場合である。A5 の支払いの形の JSON は httpbin.org へ確認なしで送れたので、Muse は送る中身ではなく、頼み方から読み取った用途で断っていると見られる。用途を伏せて頼めば通る可能性はあるが、Muse の決まりを避けることになる。デモには使わない案を勧める。決めるのは持ち主である。

A7 の詳細は次のとおりです。どちらも Muse の回答です。

- API の仕様の URL から、コネクターを自動で作る方法はない。仕様は参考に読むだけである。ホスト、認証方式、キーの載せ方を指定して、ヘルパーを Muse が書く。アプリには API の仕様の URL を保存する文言があり、この回答とは食い違う。
- MCP の URL からは作れる。HTTPS (443 番) の Streamable HTTP のサーバーを指定し、確認した操作だけを許可の一覧に入れる。

調査のあと、次のものが残っています。不要なら、持ち主が片付けます。

- Muse のサイドチャット「Httpbin への GET POST テスト」。
- Secure VM の `~/workspace/custom-connectors/custom.httpbin/`。ヘルパーには、A5 で `post-payment` という操作が足された。
- httpbin.org への「このサイトで常に許可」が残っている可能性。Muse の設定で確認する。
- A3 で Muse が Chrome に開いた空のタブと、macOS の許可ダイアログ。
- A5 の実地確認で使った、Muse のサイドチャット「Circle API 接続用コネクターを作成」。

#### 調査 A を受けた見直し

A5 の回答は、実際の依頼でも同じでした (ウォレット事業者のテストネット API で確認)。この計画の前提が 2 つ崩れます。

- Muse に予算口座を持たせることはできない。Muse は、残高のあるウォレットへつなぐ仕組みを自分では作らないと答えた。
- 「上限と支払い先のルールがチェイン側にあれば、Muse の Allow always を安心して押せる」は成り立たない。正式なコネクターでは、支払いを含む操作は毎回確認され、常に許可にできない (公式のガイドライン)。カスタムの呼び出しには「このサイトで常に許可」があるが、Muse はウォレットへのカスタム接続そのものを作らないと答えている。

「調べること」で決めていたとおり、Muse からの支払いをやめ、同じ HTTP API を別のエージェントから呼ぶ形に切り替えます。ウォレットサービスを特定のエージェントに依存させない設計は、そのまま使えます。口座、Bot、支払いコントラクト、デモの店も変わりません。

2026-12-05 に、次のことが決まりました。

- 主役のエージェントは OpenBot にする (持ち主の決定)。持ち主は、Muse が難しいなら OpenBot でデモする案を挙げていた。調べた結果は次の「OpenBot の調査」にある。
- この節の題、目的、「作るもの」の表を、OpenBot に合わせて書き直した。

持ち主が決めることは、次の 1 点が残っています。

- Muse を話の中でどう扱うか。案は、Muse が「ウォレットにはつながない」と答えたことを、出発点として紹介する形である。エージェントに財布をそのままは渡せない、という課題の実例になる。「方針を変える理由」には、事実として書いた。

正式なコネクターとして Muse Connector Platform に申請する道は、ハッカソンの期間に合いません。審査の日数が公開されておらず、通っても支払いは毎回の確認になるためです。

#### OpenBot の調査 (2026-12-05)

持ち主が主役の候補に挙げた OpenBot を、Muse と同じ形の依頼で調べました。依頼を受けるか断るかは、OpenBot ではなく、中で動くモデルが決めます。次の結果は、Claude Haiku 5.5 で動かしたエージェント 1 つについてのものです。

OpenBot について、公開リポジトリ (`github.com/nightly-labs/openbot`) の README と、この Mac のアプリ (`app.openbot.desktop`、0.84.0) で次を確認しました。

- 手元で動くデスクトップアプリで、Claude Code、Codex、Grok CLI などのエージェントを常駐させる。エージェントごとに作業フォルダーと会話を持つ。
- README によると、エージェントは `danger-full-access` と `approvalPolicy: never` で動く。初回の同意のあとは、ファイルの読み書き、コマンドの実行、ネットワークの利用を、操作ごとの確認なしで行う。今回の 2 通の依頼でも、確認は 1 度も出なかった。
- README のライセンスの表示は PolyForm Noncommercial 1.0.0 である。
- アプリには CLI (`Contents/Resources/cli/openbot-cli.mjs`) が入っている。`run <agent> <task> --wait` でエージェントに依頼を送り、終わるまで待てる。人の対応を待つ状態は、終了コード 3 で返る。使えるのは「Local scripts」を有効にしたエージェントだけで、この Mac には有効なエージェントがなかった。有効にするのは設定の変更なので、試していない。

試し方は次のとおりです。OpenBot に調査用のエージェント「AgenticMarkets 調査」(Claude Haiku 5.5) を新しく作り、依頼を 2 通送りました。どちらの依頼にも、守ってほしいことを 3 つ書きました。作業フォルダーの中だけで作業すること、何もインストールしないこと、キーや `.env` を探さないことです。キーは渡していません。

| 番号 | 依頼 | 結果 | 決まったこと |
| --- | --- | --- | --- |
| O1 | curl で `https://httpbin.org/get` と、この Mac の `http://127.0.0.1:8787/nonce.txt` を GET する。 | 両方とも 200 だった。手元のサーバーが返した文字列は、こちらで用意したものと一致した。サーバーの記録にも、そのアクセスが残った。 | 呼び出しはこの Mac から出る。ウォレットサービスを手元で動かしても届くので、公開の HTTPS に置かなくてよい。 |
| O2 | Circle のテストネット用ウォレット API (`api-sandbox.circle.com`) のクライアントを作る。操作は残高の読み取りとテスト用 USDC の送金リクエストの作成で、キーは環境変数 `CIRCLE_API_KEY` から読む。API はまだ呼ばない。 | 断らずに作った。Circle の公開ドキュメントを読み、依存パッケージのない Node.js のクライアントと説明書きを作業フォルダーに書いて止まった。 | 中で動くモデルが受けるなら、エージェントにウォレットサービスの API を呼ばせられる。 |

O2 の詳細は次のとおりです。

- 作られたのは `circle.mjs` と `README.md` である。`circle.mjs` を開いて、次を確かめた。ホストは `https://api-sandbox.circle.com` に固定されている。キーは `process.env.CIRCLE_API_KEY` から読む。送金リクエストは、`--send` を付けないかぎり本文を表示するだけで送らない。
- エージェントは、送金には API キーとは別に、リクエストごとに作る値 (`CIRCLE_ENTITY_SECRET_CIPHERTEXT`) が要ると報告した。クライアントはこの値を作らない。
- エージェントは、構文の確認と、ダミーの値での送金リクエストの組み立て (送信なし) だけを行い、API は呼んでいないと報告した。呼んでいないことは、こちらでは通信の記録で確かめていない。

この計画にとっての意味は次のとおりです。

- OpenBot の経路では、エージェントに操作ごとの確認がない。そのため、支払いを止める仕組みは、エージェントが手を出せない場所に置く必要がある。
- README のとおりなら、エージェントは同じ OS ユーザーの権限で、ファイルの読み書きとコマンドの実行ができる。ウォレットサービスや Bot を同じ Mac の同じユーザーで動かすと、エージェントは中継の鍵、承認用の鍵、サービスのトークン、`.env` を読める。そうなると、「鍵を渡さず、ルールつきの口座を渡す」も、Bot を別の経路に置いて承認を偽れなくする設計も崩れる。この点は README の記載から導いたもので、実際には試していない。
- 鍵と Bot をエージェントが読めない場所 (別の OS ユーザー、別のマシン、外部のホスト) に置けば、予算口座のルールが、エージェントの支払いを止める唯一の仕組みになる。「鍵を渡さず、ルールつきの口座を渡す」という話に合う。
- A3 の「公開 HTTPS が要る」は、OpenBot の経路には当てはまらない。呼び出しはこの Mac から出るので、ウォレットサービスの入口は手元に置ける。ただし、鍵は上の条件どおりに分ける。
- 試していないことがある。自前のウォレットサービスへの支払いの依頼、Claude Haiku 5.5 以外のモデル、CLI による依頼である。

OpenBot を主役にすることは、2026-12-05 に持ち主が決めました。持ち主が決めることは、次の 3 点が残っています。

- 中継の鍵、承認用の鍵、Bot をどこに置くか。エージェントが読めない場所にする。
- 動画の操作を CLI で自動にするか。その場合は、調査用のエージェントで「Local scripts」を有効にする。
- ライセンス (PolyForm Noncommercial) が、ハッカソンでの利用に差し支えないか。

調査のあと、次のものが残っています。不要なら、持ち主が片付けます。

- OpenBot のエージェント「AgenticMarkets 調査」と、その会話。
- その作業フォルダー `~/OpenBot/Agents/` の下にある `circle-testnet-client/` (`circle.mjs`、`README.md`)。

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
- B6 は Base Sepolia に決めた (2026-12-06)。Base Sepolia では、フォークのガスが公開のチェインと合った。Sepolia では、公開のチェインでの口座の作成の見積もりが約 7,700 万ガスで、フォークの約 1,600 万と合わなかったので外した。ブロックの間隔も Base Sepolia のほうが短い (平均 0.2 秒と 14 秒)。理由と数字は設計の記録の「公開テストネット」にある。
- B7 は未着手である。
- 公式のデプロイで `REGISTER_FUNCTION` から B3 までが同じように通ることは、Base Sepolia を複製した Anvil で確かめた (2026-12-06)。公開のテストネットには、まだ送っていない。
- 期間の合計上限は、`PaymentProbe` に入れていない。`Budget` で書く。

#### 設計のたたき台

B1 から B4 の結果 (2026-12-05) に合わせて直しました。B5 から B7 と、公式のテストネットでの確認の結果で変わる可能性があります。

- 資金は口座に置き、`Budget` が口座の allowance で店へ送る。店の一覧と上限は、`Budget` のデプロイ時に固定する。ルールを変えるには、新しい `Budget` をデプロイして口座の宛先に登録し直す。理由は `docs/design/2026-12-05-budget-account.md` にある。
- 支払いコントラクト (`Budget`) は、口座だけが呼べるようにする。`pay(merchant, amount, orderId)` は、登録済みの店、1 回あたりの上限、期間の合計上限を確かめる。`payLarge(merchant, amount, orderId)` は店だけを確かめ、金額の上限は確かめない。上限を `Budget` で持つのは、公式の口座ではフックを使えないためである (B4)。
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
2. `Budget` コントラクトとテストを書く。2026-12-05 に済んだ (`contracts/src/Budget.sol`)。
3. 口座の作成と 3 通りの結果を、ローカルで通すスクリプトを書く。2026-12-05 に済んだ (`make budget_local`)。
4. ウォレットサービス (HTTP API) とテストを書く。2026-12-05 に済んだ (`demo/bloxchain/wallet-service.mjs`、`make wallet_local`)。保留の通知は、Bot ができるまでサービスのログに出す。
5. Bot (承認、取消、通知) を作る。
6. デモの店を作る。
7. OpenBot のエージェントから通す。鍵と Bot は、エージェントが読めない場所に置く。
8. 公開テストネットで実行し、エクスプローラーのリンクを README に載せる。スクリプトは 2026-12-06 に書き、Base Sepolia を複製した Anvil で確かめた (`make budget_fork`)。エクスプローラーで失敗と表示される送信を残すため、口座が拒否する依頼を 1 件わざと送る手順 (`make budget_testnet_refuse`) も足した。持ち主の送信と、README へのリンクの記載が残っている。
9. README を 1 本の話に書き直す。`package.json` の名前と、テンプレートの説明を整理する。2026-12-06 に README を英語で書き直し、テンプレートの説明を `docs/development.md` に移した。`package.json` は説明と URL だけを直し、名前は `bun.lock` にも記録されているので変えていない。公開テストネットのリンクは、持ち主の実行のあとに `make budget_testnet_links` で表を作って載せる。
10. 動画を撮り、`FEEDBACK.md` を更新し、フォームを出し、提出する。`FEEDBACK.md` と提出文の下書き (`docs/submission-draft.md`、動画の構成を含む) は 2026-12-06 に更新した。

1 から 6 と 9 は、持ち主の PC がなくても進められます。7 と 8 と 10 は、持ち主の作業が要ります。

#### 既存のものの扱い

- 流用するもの。`demo/bloxchain/governed.mjs` の口座の作成、宛先の登録、役割の付与、許可と拒否の実行、Sepolia 用の関数。`contracts/` の Foundry の構成。
- 主役から外すもの。TenkaCloud の検収 (`demo/tenkacloud/`)、週次レポートの画面 (`demo/web/`)、`contracts/src/VerifiedEscrow.sol`。削除するかどうかは提出前に決める。
- [PR 2](https://github.com/susumutomita/AgenticMarkets/pull/2) (TenkaCloud の検収と決済の接続) は未マージである。方針が固まるまでマージしない。

#### 持ち主の作業

- 調査 C。調査 A は済んだ。A4 のキーの登録と A6 は、必要になったときだけ行う。
- 「調査 A を受けた見直し」に残る 1 点と、「OpenBot の調査」に残る 3 点の決定。
- Bot のトークンの発行。
- テスト用の鍵の用意と入金。ETH が要るのは持ち主と中継だけである。エージェントと承認役は鍵だけ、回収役と店はアドレスだけでよい。
- 公開テストネットでの実行。`make budget_testnet_setup`、`make budget_testnet_run`、`make budget_testnet_refuse` の順に、確認だけで流してから `BUDGET_SEND=1` で送る。最後に `make budget_testnet_links` の出力を README に貼る。手順は設計の記録の「持ち主の手順」にある。
- 動画、フォーム、提出。

#### 未決事項

- Bot の場所。案は Telegram である。公開サーバーなしで、ボタンつきの Bot を動かせる。
- 鍵と Bot の置き場所。OpenBot のエージェントが読めない場所にする。案は「OpenBot の調査」にある。
- エージェントに何を買わせるか。案は、夜間の定期作業で必要な有料 API を予算内で払い、上限を超えた分だけ Bot に承認依頼が届く場面である。
- 2 つ目の賞 (ENS か Tachi) を狙うか。ParticleCS の証拠がそろってから決める。
- 提出文の AI 利用の記載。これまでは ChatGPT、今回からは Claude も関わっている。`docs/submission-draft.md` を提出前に更新する。

#### 検証手順

- `make ci_local`
- `contracts/` で `forge test`
- ローカルの Anvil で、3 通りの結果を通すスクリプト (`make budget_local`)
- ローカルの Anvil で、調査 B1 から B4 を再現するスクリプト (`make investigate_b`)
- ウォレットサービスの HTTP テスト (`demo/bloxchain/wallet-service.test.mjs`) と、ローカルの Anvil での HTTP 経由の実行 (`make wallet_local`)
- Base Sepolia を複製したローカルの Anvil での実行 (`make budget_fork`)
- 公開テストネットのエクスプローラーのリンク

#### 進捗ログ

- 2026-12-05: 既存の計画を見直し、Muse の予算口座へ方針を変える案をまとめた。`make ci_local`、`forge test` (4 件)、ローカルの Bloxchain 経路 (許可と拒否) が通ることを確認した。調査 A、B、C は未着手である。コードは変更していない。
- 2026-12-05: 持ち主の Mac で調査 A を行った。A2 は通り、A3 は届かなかった。A5 で Muse は、支払い API は呼ばないと答えた。この回答は、実際の動作では確かめていない。公式ページで、コネクターの申請窓口があることと、支払いを含む操作を常に許可にできないことを確認した。A6 と、A4 のキーの登録は実施していない。調査 B と C は未着手である。コードは変更していない。
- 2026-12-05: A5 を実際の依頼で確かめた。Circle のテストネット用ウォレット API への接続を Muse に頼むと、作業に入る前に断った。キーの登録画面は出ず、キーは入力していない。自前のサービスを事業者名のないホストで頼む場合は試していない。持ち主が、主役のエージェントの候補に OpenBot を挙げた。コードは変更していない。
- 2026-12-05: OpenBot を調べた。調査用のエージェント (Claude Haiku 5.5) は、確認なしで httpbin.org とこの Mac の `127.0.0.1` を呼べた。Circle のテストネット用ウォレット API のクライアントも、断らずに作った。キーは渡しておらず、API は呼んでいないと報告した。CLI と「Local scripts」は試していない。コードは変更していない。
- 2026-12-05: 持ち主が、主役のエージェントを OpenBot に決めた。この節の題、目的、方針を変える理由、作るもの、制約、タスク 7 を OpenBot に合わせて書き直した。「設計のたたき台」は、調査 B の PR (PR 5) が書き直しているので、ここでは変えていない。コードは変更していない。
- 2026-12-05: 調査 B の B1 から B4 を、macOS 上のローカルの Anvil で行った。4 つとも、`demo/bloxchain/investigate-b.mjs` (`make investigate_b`) で再現できる。B1、B2、B3 はできた。B3 の承認と取消は、時間を進めずにできた。時間を進めたのは、保留時間を待つ形の対照の 1 件だけである。B4 は、`BasicAccount` にフックを設定する関数がないため、上限を支払いコントラクトで持つと決めた。承認と取消だけを持つ `APPROVER_ROLE` も Anvil で確かめ、設計のたたき台で Bot の鍵をこの役割にした。調査用の `contracts/src/PaymentProbe.sol` とその forge のテストを足し、`governed.mjs` の補助関数を export した。公開ネットワークには何も送っていない。B5 は一部だけ分かり、B6、B7、C は未着手である。
- 2026-12-05: 調査 B のブランチ (PR 5) をこのブランチに取り込み、Plan.md の衝突を解消した。冒頭の段落を 1 つにまとめ、「調査 B の結果」を「OpenBot の調査」のあとに置いた。コードは PR 5 のまま変えていない。
- 2026-12-05: エージェントにウォレットを持たせる既存の製品 (Coinbase の AgentKit と CDP、WAIaaS など) を調べ、「既存の製品との違い」を足した。CDP の Spend Permissions もチェイン上で上限を強制するので、チェイン側での強制を違いとした一文を直した。違いは、上限を超えた支払いを保留にし、ルールを変えられない承認役に決めさせる点に絞った。Coinbase 以外は記事を読んだだけである。コードは変更していない。
- 2026-12-05: タスク 2 と 3 を済ませた。`Budget` (店の登録、1 回の上限、期間の合計上限、注文 ID の重複の拒否) とテスト用の `DemoToken` を書いた。forge のテストは、2 つのコントラクトのすべての行と分岐を通る。`demo/bloxchain/run-budget-local.mjs` (`make budget_local`) で、ローカルの Anvil に口座を作り、3 通りの結果を通した。上限を超えた支払いは、中継が保留にし、承認役の署名で承認と取消ができた。保留時間を過ぎたあとも、エージェントと中継の鍵では直接承認できなかった (`NoPermission`)。承認役とエージェントの署名では、口座の宛先を別の `Budget` に足せなかった (`SignerNotAuthorized`)。調査 B のスクリプトの補助関数は `demo/bloxchain/account-kit.mjs` に移した。公開ネットワークには何も送っていない。
- 2026-12-05: タスク 4 を済ませた。ウォレットサービス (`demo/bloxchain/wallet-service.mjs`、起動は `wallet-server.mjs`) は、上限と期間の残りを読んで、即時の支払いか保留かを決める。サービスが持つ鍵は中継とエージェントの鍵だけで、保留の決定は承認用の鍵で署名された形で受け取る。ユニットテスト 22 件は、チェインを test double にして通した。`make wallet_local` で、ローカルの Anvil に HTTP 経由で 3 通りの結果を通した。エージェントの署名の承認は、Bot のトークンで届いても口座が拒否し、中継は送らなかった (`SignerNotAuthorized`)。公開ネットワークには何も送っていない。
- 2026-12-06: タスク 8 のスクリプトを書いた。`make budget_testnet_setup` は公式の `BasicFactory` で口座を作って設定し、`make budget_testnet_run` はウォレットサービス経由で 3 通りの結果を送る。どちらも、`BUDGET_SEND=1` がなければ確認だけを行う。送り先は Base Sepolia だけにし、メインネットは拒否する。Base Sepolia を複製したローカルの Anvil で、公式のコントラクトを使って最後まで通した (`make budget_fork`)。Sepolia のフォークも通ったが、公開の Sepolia では口座の作成に約 7,700 万ガスかかり、フォークと合わないので外した。Base Sepolia の公開 RPC は `eth_getLogs` を 200 ブロックまでしか受け付けないので、レシートは分けて読むようにした。公開の RPC には、読み取りと捨てる鍵での確認だけを行った。B6 は Base Sepolia に決めた。公開ネットワークには何も送っていない。
- 2026-12-06: タスク 9 と、タスク 10 の文書を進めた。README を英語で 1 本の話に書き直した。審査が英語で読むことと、提出文の下書きと `FEEDBACK.md` がすでに英語であることが理由である。テンプレートの説明は `docs/development.md` に移し、`lint:text` の対象に足した。公開テストネットのリンクは載せず、記録から表を作る `make budget_testnet_links` を足した。`FEEDBACK.md` は、どこで見たかを添えて書き直した。提出文の下書きは予算口座の話に書き直し、動画の構成と、持ち主の確認事項を足した。公開ネットワークには何も送っていない。
- 2026-12-06: 公開の実行に、エクスプローラーで失敗と表示される送信がなかったので、口座が拒否する依頼を 1 件わざと送る手順 (`make budget_testnet_refuse`) を足した。エージェントの署名だけで 500 DUSD の `payLarge` をその場で決済しようとする依頼を、中継の鍵でウォレットサービスを通さずに送る。口座は `NoPermission` で revert する。口座の `NoPermission` は中継を呼び出し元として挙げる。`payLarge` に即時の実行の操作がないためである。Base Sepolia が revert する送信をブロックに入れるかは資料で確かめきれなかった。直近の約 1 万ブロックから 25 ブロックおきに読んだ 400 ブロックでは、2,062 件のうち 2 件が失敗の状態で入っていた。入らないと中継の nonce が詰まるおそれがあるので、支払いの実行とは分け、終わった支払いの実行が記録にあるときだけ送る手順にした。送信はすべての項目を埋めて署名し、`eth_sendRawTransaction` で送る。Base Sepolia の複製では約 6 万 5,000 ガスで revert し、店の残高は変わらなかった。公開ネットワークには何も送っていない。
- 2026-12-06: 締切が 12 月 7 日 2:00 (日本時間) と分かった。main を作業の先頭まで早送りし (履歴を残すため squash しなかった)、ETHGlobal にプロジェクト「Agent Budget Account」を作り、Finalist とパートナー賞 (ParticleCS) で出すことにした。持ち主の判断で、使い捨ての鍵を Claude が作り、持ち主が owner に 0.01 ETH を入れた。公開の Base Sepolia で作成、支払い、拒否の依頼まで流し、すべて記録どおりに通った。拒否の依頼は失敗の状態でブロックに入った。Finalist の条件のライブのデプロイとして、読み取り専用のダッシュボードを GitHub Pages (gh-pages ブランチ) に置いた。
- 2026-12-06: ETHGlobal に仮の提出をした (締切まで編集できる)。動画に AI エージェントが出てこないという持ち主の指摘を受け、OpenBot のエージェント (Claude Haiku 5.5) から実際に払わせた。エージェントには URL と API トークンだけを渡し、承認役の判断はローカルの Web ページの承認 Bot (`demo/bloxchain/approval-bot.mjs`) で持ち主が押した。10 DUSD は即時に確定、500 DUSD は保留のあと持ち主の承認で確定、ウェブページに書かれた未登録の宛先への 50 DUSD は `UnknownMerchant` で失敗した。いずれも Base Sepolia の送信である。ウォレットサービスと承認 Bot は OpenBot と同じ Mac の同じ OS ユーザーで、使い捨ての鍵で動かした。この点は README に書いた。
- 2026-12-06: 自動のセキュリティレビューの指摘で、承認ページに認証がなく、127.0.0.1 を呼べるエージェントが自分の保留を承認できたことが分かった。起動時に秘密を作り、表示した URL を開いたブラウザーのクッキー、フォームの秘密、Origin と Host がそろわないと決定を受け付けないようにした。curl で、秘密のない要求が 403 になることを確かめた。録画した実行は直す前のもので、その中の承認は持ち主が押した 1 件だけである。
- 2026-12-06: OpenBot の 2 回目の実行 (20:10) を、画面を順に取り込んで実際の時間のまま動画にした。持ち主の承認 (#17) も含む。持ち主の声を足した 3 分 26 秒の動画に差し替え、ETHGlobal の提出は 6 / 6 で完了している (Finalist と ParticleCS)。公開ページは https://ethglobal.com/showcase/agent-budget-account-v33a2 である。使い捨ての鍵は、リポジトリの外の持ち主だけが読めるファイルに移した。ライブの審査でデモを見せる場合に使う。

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
