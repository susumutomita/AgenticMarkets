# Agent Budget Account: the ETHGlobal submission

The text below is what goes into the ETHGlobal Agentic Markets submission form, field by field. The deadline is 2026-12-06 12:00 EST (2026-12-07 02:00 JST). The submission is for the Top 10 finalist prizes and the ParticleCS partner prize (Best Governed Agentic App with Bloxchain Protocol). Finalist judging needs a live deployment: the read-only dashboard on GitHub Pages.

## Project details

**Project name.** Agent Budget Account

**Category.** Artificial Intelligence

**Demo link.** https://susumutomita.github.io/AgenticMarkets/ (the live dashboard; the transaction table is in the README's Evidence section)

**Short description (100 characters at most).**

An AI agent pays from an on-chain budget: small payments settle, big ones wait for a human.

**Description.**

AI agents that run errands need to pay for things: an API call, a dataset, a small purchase. Handing an agent a funded wallet puts everything behind one key, checks in the agent's own code can be bypassed, and asking a person to approve every payment defeats the point of an agent.

Agent Budget Account gives the agent a budget instead of a wallet. The budget is a Bloxchain governed Account, minted from the official BasicFactory on Base Sepolia, and three outcomes are enforced on chain:

1. Allowed. A payment to a listed merchant within 100 DUSD per payment and 150 DUSD per day settles on the agent's signature alone.
2. Held. A larger payment cannot settle on the agent's signature. It is filed as a held request and waits until an approver signs approve or cancel. The approver's role can do nothing else: it cannot change a rule or whitelist another contract.
3. Rejected. A payment to an unlisted merchant fails on chain, whatever the amount, and no human is asked to approve it.

The agent holds only an API token for a wallet service. The service holds the agent's signing key and the relay key, reads the caps, and either sends the payment or files the hold. The chain does not rely on the service: a 500 DUSD payment signed by the agent and sent straight to the account in one step reverts with NoPermission, because no role can skip the hold.

In the demo, a real OpenBot agent (Claude Haiku 5.5), given only the API token, bought a 10 DUSD dataset (settled at once), a 500 DUSD plan (held until the participant pressed Approve in the approval Bot), and tried to pay an address that a web page asked for (rejected on chain as an unknown merchant). All of it is on Base Sepolia, linked in the README.

**How it's made.**

Contracts. A small Solidity `Budget` contract holds the merchant list, the cap per payment, the cap per day, and refuses an order id that was already settled. `DemoToken` (DUSD) is the test stablecoin. Foundry tests cover every line and branch of both.

Bloxchain. We use `@bloxchain/contracts` 2.0.0 and `@bloxchain/sdk` 2.0.2 with the official Base Sepolia deployment. The account is a BasicAccount minted from the official BasicFactory. We register `pay` and `payLarge` with REGISTER_FUNCTION and whitelist `Budget` as their only target. Two custom roles split the authority: AGENT_ROLE may sign `pay` only, and APPROVER_ROLE may sign approve or cancel on a held `payLarge` only. `payLarge` is registered without the one-step actions, so it can only enter as a held request. The finding that made review-before-settle practical: a signed approval settles a held request at once, before the one-day minimum time lock ends.

Wallet service. A small Node HTTP API on viem. It simulates every call from the relay before sending, so refusals by the account never cost gas. It also decodes the account's TransactionEvent and TxExecutionResult logs: a payment refused by `Budget` is a successful outer transaction with a FAILED inner record, and the service reports it as refused.

Scripts. The Base Sepolia scripts check the chain id, the official contract code, the balances and that every role has its own key before sending. They record every transaction hash, and the README's evidence table is generated from that record. Everything ran end to end on an Anvil fork of Base Sepolia with the official contracts before anything was sent publicly.

Built with Claude Code; the README lists what AI wrote and what the participant did.

**GitHub repository.** https://github.com/susumutomita/AgenticMarkets

## Partner prize: ParticleCS

**How we use Bloxchain.** One governed Account from the official BasicFactory on Base Sepolia, with four actors under on-chain guardrails: owner, relay (broadcaster), a custom AGENT_ROLE and a custom APPROVER_ROLE. REGISTER_FUNCTION and target whitelists restrict `pay` and `payLarge` to the `Budget` contract. Routine payments run under pre-approved rules on the agent's signature; payments above the caps wait as held requests until the approver signs approve or cancel, which settles before the time lock ends. The README links every setup and payment transaction, including one the account rejects on chain.

**Feedback.** See [FEEDBACK.md](https://github.com/susumutomita/AgenticMarkets/blob/main/FEEDBACK.md). In short: signed approval before the time lock is powerful but undocumented; outer success with inner failure is easy to misread on an explorer; amount limits need their own contract; the guard batch gas envelope covers small batches only.

**Builder Feedback Form.** Submitted on 2026-12-06 with the repository URL and the link to `FEEDBACK.md`.

## Bloxchain Builder Feedback Form

- **Project name and repository.** Agent Budget Account, https://github.com/susumutomita/AgenticMarkets (feedback: https://github.com/susumutomita/AgenticMarkets/blob/main/FEEDBACK.md)
- **X handle.** @tonitoni415
- **Networks.** Base, testnet.
- **Package versions.** `@bloxchain/sdk` 2.0.2, `@bloxchain/contracts` 2.0.0.
- **Setup.** Multiple actors sharing one governed Account.
- **What worked on chain.** Allowlisted contracts and actions; review window / time-locked approval; on-chain cancellation or rejection; meta-transactions (signed off-chain).
- **Overall developer experience.** 3 of 5.
- **Most friction.** Same points as `FEEDBACK.md`: a call refused by the target mines as a successful outer transaction with a FAILED inner record, which an explorer shows as green; reading a record needs a role holder as `from`; `GAS_ENVELOPE.guardConfigBatch` is too small for several REGISTER_FUNCTION actions in one batch; amount limits need their own contract because BasicAccount has no hooks; signed approval before the time lock works but is undocumented; a Sepolia fork does not reproduce public Sepolia gas for the mint.
- **Continue after the hackathon.** Maybe. **Follow-up.** Yes.
- **Anything else.** The implementation was written with Claude Code under the participant's direction and review; the README lists which files.

## Evidence

- Base Sepolia, 2026-12-06: the account `0xfc6fD1f1E63b66D6334C450817D5c9aE564966B9`, minted from the official BasicFactory, every setup transaction, the three outcomes and the refused request, all linked in the README's Evidence section. The command output is in `docs/evidence/base-sepolia-run.md`.
- A payment refused by `Budget` mines as a successful outer transaction with a FAILED inner record (`TransactionEvent` and `TxExecutionResult` in the account's logs). The README and the live dashboard show the account's record next to each transaction.
- One request that the account itself refuses is sent on purpose, so that a failed transaction exists: the agent signs a 500 DUSD `payLarge` to settle in one step, skipping the hold, and the relay sends it straight to the account, bypassing the wallet service. Base Sepolia mined it as reverted with `NoPermission`, which names the relay as the caller because `payLarge` has no one-step action.
- Before the public run: forge tests, the three outcomes on local Anvil, and the full Base Sepolia scripts against an Anvil fork of Base Sepolia with the official contracts.

## Not done

- A chat approval Bot (Telegram). The approval Bot is a local web page.
- The demo shop. The agent pays a listed vendor address directly.
- Running the wallet service and the Bot under a separate OS user from the agent.

## What is new, what is reused, and AI use

See the README sections of the same names. In short: the first commit is the public template `susumutomita/typescript-template`; everything for this submission was written on 2026-12-05 and 12-06; Claude Code wrote most of the code and documents under the participant's direction and review.

## Demo video

The script is in `docs/demo-video-script.md`. Requirements: 2 to 4 minutes, at least 720p, the participant's real voice, no music, no speed-up, not recorded on a phone.

## Submission checklist

- [x] Confirm the deadline, the track rules and the treatment of existing code on the event site.
- [x] Fast-forward `main` to the submission branch, keeping the commit history.
- [x] Create the project on the dashboard.
- [x] Run the Base Sepolia setup, the payments and the refused request, and add the generated table to the README.
- [x] Record the video and upload it on the dashboard (3:26, with the live OpenBot run).
- [x] Submit the [Bloxchain Builder Feedback Form](https://forms.gle/DKkTisEkeEeh7nay7) with the repository URL and the link to `FEEDBACK.md`.
- [x] Fill in the dashboard form from this file, select the ParticleCS prize, and submit (submitted on 2026-12-06 for the finalist and ParticleCS prizes: https://ethglobal.com/showcase/agent-budget-account-v33a2).
