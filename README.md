# AgenticMarkets: a budget account for an AI agent, enforced on chain

AgenticMarkets gives an AI agent a budget account instead of a wallet. The agent can pay on its own, but only inside rules that the chain enforces:

1. **Allowed.** A payment to a listed merchant within the caps settles on the agent's signature alone.
2. **Held.** A payment above the caps cannot settle on the agent's signature. It waits on chain until an approver approves or cancels it. The approver decides on held payments and cannot change any rule.
3. **Rejected.** A payment to a merchant that is not listed fails on chain, whatever the amount.

The account is a [Bloxchain](https://docs.bloxchain.app/developers) governed Account, minted from the official `BasicFactory`. A small `Budget` contract holds the merchant list and the caps. The project targets the ParticleCS prize, Best Governed Agentic App with Bloxchain Protocol.

**Live dashboard: https://susumutomita.github.io/AgenticMarkets/** reads the account on Base Sepolia in your browser. It shows the balance and caps, checks what the chain would do with a payment you enter, and lists every transaction with its status read from the chain. It holds no key and sends nothing.

## Status

| Piece | State |
| --- | --- |
| `Budget` contract and the governed account setup | Done. Forge tests and local Anvil runs. |
| Wallet service, the HTTP API the agent calls | Done. Unit tests and local Anvil runs. |
| Base Sepolia setup and payment scripts | Done. Run end to end against an Anvil fork of Base Sepolia, using the official Bloxchain contracts. |
| Public Base Sepolia run and explorer links | **Not run yet.** The owner sends it with their own keys. |
| Live dashboard (read-only) | Done. Published on GitHub Pages from `demo/bloxchain/dashboard/`; checked against an Anvil copy of Base Sepolia. |
| Approval Bot | Not built. Held payments are announced in the wallet service's log. |
| Demo shop | Not built. |
| OpenBot agent calling the wallet service | Not connected yet. |

## Who can do what

The agent itself never holds a key. It calls the wallet service with an API token.

| Actor | Where the key lives | Can | Cannot (error on chain) |
| --- | --- | --- | --- |
| Owner | With the owner only | Mint the account, register functions and targets, create roles, approve or cancel held payments | (none) |
| Agent | In the wallet service | Sign `pay` | Pay large amounts in one step (`NoPermission`), approve its own held payment (`SignerNotAuthorized`) |
| Relay (broadcaster) | In the wallet service | Send signed requests, file a held request | Settle a held payment on its own, even after the time lock (`NoPermission`) |
| Approver | In the approval Bot | Sign approve or cancel on a held `payLarge` | Change a rule or whitelist another contract (`SignerNotAuthorized`) |
| Recovery | Address only | Bloxchain's recovery role | (unused in the demo) |

## Architecture

```mermaid
flowchart LR
  Agent["AI agent (API token only)"] -->|"POST /payments"| Service["Wallet service (agent key, relay key)"]
  Bot["Approval Bot, planned (approver key)"] -->|"signed approve or cancel"| Service
  Service -->|"within caps: pay, signed by the agent"| Account["Governed Account (official BasicFactory)"]
  Service -->|"over caps: held payLarge request"| Account
  Account -->|"pay or payLarge"| Budget["Budget (merchant list, caps)"]
  Budget -->|"transferFrom"| Merchant["Listed merchant"]
```

The wallet service reads the caps and the period's remaining amount, then sends either a `pay` signed by the agent or a held `payLarge` request. It routes a payment to an unlisted merchant to `pay` whatever the amount, so the chain refuses it instead of asking the owner to approve it. The service keeps no state: payment status comes from the account's records, and receipts from `Budget`'s `Paid` events.

### What the chain enforces

On the account (Bloxchain):

- `pay` and `payLarge` may call `Budget` and nothing else. `approve` may call `DemoToken` and nothing else.
- `payLarge` has no one-step action, so it can only enter as a held request. No role can skip the hold.
- The agent may sign `pay` only. The approver may sign approve or cancel on `payLarge` only. A signed approval settles at once, before the one-day time lock ends.

In `Budget`:

- Only the account may call it.
- Both `pay` and `payLarge` refuse an unlisted merchant, a zero amount and an order id that was already settled.
- `pay` also checks the cap per payment and the total per period. `payLarge` does not, because a person approved its amount.

The demo rules are 100 DUSD per payment and 150 DUSD per day. They are fixed when `Budget` is deployed. Changing them means deploying a new `Budget` and whitelisting it, which only the owner can do. Funds stay in the account; `Budget` pulls them through the account's token allowance.

### How a rejection shows up

- **Refused by `Budget`** (`UnknownMerchant`, `OverCap`, `OverPeriodCap`, `OrderAlreadySettled`). The outer transaction succeeds, because the account accepted the request, and the account records the inner call as FAILED. The result is in the account's logs: `TransactionEvent` carries the status and `TxExecutionResult` carries the revert data. The scripts decode both and print, for example, `FAILED (UnknownMerchant)`.
- **Refused by the account** (wrong signer, missing permission, target not whitelisted). The call reverts. The wallet service simulates each payment and each hold decision before sending it, and does not send one that would revert, so no transaction exists. The scripts report these as not sent.
- **Sent to be refused.** To put one such refusal on chain, `make budget_testnet_refuse` sends a request the wallet service never sends: the agent signs a 500 DUSD `payLarge` to settle in one step, skipping the hold, and the relay sends it straight to the account, as a bypassed wallet service could. The account reverts the whole transaction (`NoPermission`), so it is mined with a failed status and leaves no record on the account. The error names the relay as the caller: `payLarge` has no one-step action, so no role can hold one. The script checks the error by simulation first and sends nothing if the call would pass or fail for another reason.

## Evidence

### Base Sepolia

**Not run yet.** After the owner's run, `make budget_testnet_links` prints the table for this section from `demo/bloxchain/deployments/base-sepolia.json`: the account, `Budget` and `DemoToken` addresses, every setup transaction, each payment with the status the account recorded, and the request sent to be refused.

### Local and fork checks

| Command | What it checks |
| --- | --- |
| `cd contracts && forge test` | `Budget` and `DemoToken`; `forge coverage` reports every line and branch covered |
| `make budget_local` | The three outcomes and the account-level refusals, on local Anvil |
| `make wallet_local` | The three outcomes through the wallet service's HTTP API, on local Anvil |
| `make budget_fork` | The Base Sepolia scripts against an Anvil fork of Base Sepolia, with the official contracts, including the request sent to be refused; also stopped runs, key mix-ups and that no key reaches the output |
| `make demo_test` | Unit tests of the wallet service and the testnet scripts |

Nothing in these checks is sent to a public network.

## Setup

Tested with Node.js 26.13 (22 or later should work) and Foundry 1.5.1 (`forge`, `anvil`). Bun runs the repository's lint and checks.

```bash
npm ci --prefix demo/bloxchain --ignore-scripts
(cd contracts && forge build)
```

### Run locally

```bash
anvil --host 127.0.0.1 --chain-id 31337 --hardfork osaka --silent
```

In another terminal:

```bash
make budget_local
```

```bash
make wallet_local
```

### Run against a fork of Base Sepolia

```bash
anvil --fork-url https://sepolia.base.org --host 127.0.0.1 --port 8545 --silent
```

```bash
make budget_fork
```

### Run on Base Sepolia

You need two funded wallets, owner and relay. A few thousandths of an ETH each is plenty at current fees; the check prints the exact amount. The agent and approver need keys but no ETH. The recovery and merchant roles need addresses only. Read keys without echoing them, so that they stay out of the shell history.

```bash
export BUDGET_NETWORK=base-sepolia
read -rs BUDGET_OWNER_KEY && export BUDGET_OWNER_KEY
read -rs BUDGET_RELAY_KEY && export BUDGET_RELAY_KEY
export BUDGET_AGENT=0x... BUDGET_APPROVER=0x... BUDGET_RECOVERY=0x... BUDGET_MERCHANT=0x...
make budget_testnet_setup
```

The command only checks until you add `BUDGET_SEND=1`: the chain id, the official contracts, that every role has its own address, and the balances. Then:

```bash
BUDGET_SEND=1 make budget_testnet_setup
```

```bash
read -rs BUDGET_AGENT_KEY && export BUDGET_AGENT_KEY
read -rs BUDGET_APPROVER_KEY && export BUDGET_APPROVER_KEY
BUDGET_SEND=1 make budget_testnet_run
```

After the payments, send the request that the account refuses. The command refuses to send until a payment run has finished: whether Base Sepolia mines a transaction that reverts is not proven, and one that is never mined may hold the relay's next nonce.

```bash
BUDGET_SEND=1 make budget_testnet_refuse
```

```bash
make budget_testnet_links
```

The record in `demo/bloxchain/deployments/` holds addresses and transaction hashes only. Only Base Sepolia is accepted; mainnets are refused. A public Sepolia mint takes about 77M gas against 16M on an Anvil fork, so the fork does not show whether the scripts' gas limits are enough there.

### The wallet service

`node demo/bloxchain/wallet-server.mjs` starts it on 127.0.0.1 with the `WALLET_*` variables that `demo/bloxchain/wallet-service.mjs` reads. `make budget_testnet_setup` prints the non-secret ones.

| Route | Token | Result |
| --- | --- | --- |
| `GET /balance` | Agent | Balance, caps and what is left this period |
| `POST /payments` | Agent | 201 settled, 202 held, 422 refused with the error name |
| `GET /payments/:txId` | Agent | The account's record of a payment |
| `GET /receipts` | Agent | Settled payments, from `Budget`'s `Paid` events |
| `POST /holds/:txId/approve`, `POST /holds/:txId/cancel` | Bot | Relays a decision the approver already signed |

## How this differs from an agent wallet

Agent wallets with spending rules already exist. Coinbase's CDP Policies check value limits and address allowlists off chain, and Spend Permissions enforce a periodic allowance on chain. The difference claimed here is narrower: a payment above the limits is held instead of refused, and a person decides it through an approver role that cannot change the rules. The wallet service, not the chain, decides to file the hold; the chain guarantees that such a payment cannot settle without that approval. We read the other products' documentation and did not run them.

## Keys and safety

- Keys stay out of the repository and the logs. The scripts read them from the environment and print addresses only.
- The agent holds only an API token. The approver key is meant for the Bot, and the owner key stays with the owner.
- A key in an environment variable can be read by other processes of the same OS user. Run the wallet service under a different user or machine from the agent.
- Test tokens and testnets only.

## Repository map

| Path | Contents |
| --- | --- |
| `contracts/src/Budget.sol`, `contracts/src/DemoToken.sol` | The payment rules and the demo token |
| `demo/bloxchain/budget.mjs` | Account setup and the payment steps |
| `demo/bloxchain/wallet-service.mjs`, `wallet-server.mjs` | The wallet service |
| `demo/bloxchain/testnet-*.mjs`, `budget-testnet.mjs` | The Base Sepolia scripts |
| `demo/bloxchain/dashboard/` | The live dashboard; `make dashboard_build` bundles it for the `gh-pages` branch |
| `docs/design/2026-12-05-budget-account.md` | Design record, in Japanese |
| `Plan.md` | Plan and investigation log, in Japanese |
| `FEEDBACK.md` | Feedback for the Bloxchain team |
| `docs/development.md` | Tooling inherited from the repository template, in Japanese |

The repository began as a market that pays only for verified work. That earlier demo is described in [demo/README.md](./demo/README.md) and is not part of this submission.

## What is new, what is reused

Every commit was made during the hackathon, after hacking began on 2026-12-04 (JST).

- **Reused.** The first commit (`6861430`, 83 files) is the public starter template [susumutomita/typescript-template](https://github.com/susumutomita/typescript-template): Bun, Biome, ESLint, textlint and the harness scripts described in `docs/development.md`. Bloxchain's contracts and SDK, viem and Foundry are used as published.
- **Built on 2026-12-04, not part of this submission.** The verified-work market in `demo/`, `contracts/src/VerifiedEscrow.sol` and `DemoReward.sol`, and the first Bloxchain probe: `demo/bloxchain/governed.mjs`, `run-local.mjs` and `preflight-sepolia.mjs`. `governed.mjs` is still used for deployment helpers.
- **Built on 2026-12-05 and 12-06, the submission.**
  - `contracts/src/Budget.sol` and `DemoToken.sol`, with their tests. `PaymentProbe.sol` was an investigation contract.
  - Every other file in `demo/bloxchain/`: the account setup, the wallet service, the local, fork and Base Sepolia scripts, and their tests.
  - This README, `FEEDBACK.md`, `docs/design/2026-12-05-budget-account.md` and `Plan.md`.

## AI use

- **Claude (Claude Code) wrote most of the code and documents of the submission**, working from the participant's direction and review:
  - `Budget.sol`, `DemoToken.sol` and their tests.
  - Everything in `demo/bloxchain/`.
  - This README, `FEEDBACK.md`, the design record and the investigation log in `Plan.md`.
  - It also operated the participant's computer to try the Muse and OpenBot agents (recorded in `Plan.md`).
- **ChatGPT** assisted with the 2026-12-04 verified-work market and its first submission copy.
- **The participant** did the following:
  - Chose the problem, the prize and the agent.
  - Decided each design question that `Plan.md` lists as theirs.
  - Reviewed the pull requests.
  - Approved every action that touched a public network or a public page.
  - Funded the Base Sepolia wallets.
  - Recorded the demo video.
- **Planning artifacts.** `Plan.md` and `docs/design/` are the specs and logs that directed the work. No spec-driven tool was used.

## License

MIT
