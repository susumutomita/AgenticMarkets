# AgenticMarkets: a budget account for an AI agent

**Short description.** A budget account for AI agents: small payments settle at once, large ones wait on chain for a person.

## The problem

An agent that runs errands needs to pay for things: an API call, a dataset, a small purchase. Giving it a funded wallet puts everything behind one key. Checks in the agent's own code or in a hosted service can be bypassed or misconfigured. Asking a person to approve every payment defeats the point of an agent.

## What we built

A budget account on a Bloxchain governed Account, minted from the official `BasicFactory`, with three outcomes enforced on chain:

1. **Allowed.** A payment to a listed merchant within 100 DUSD per payment and 150 DUSD per day settles on the agent's signature alone.
2. **Held.** A larger payment cannot settle on the agent's signature. It waits as a held request until an approver signs approve or cancel. The approver's role can do nothing else: it cannot change a rule or whitelist another contract.
3. **Rejected.** A payment to a merchant that is not listed fails on chain, whatever the amount, and the owner is not asked to approve it.

The agent never holds a key. It calls a wallet service with an API token; the service holds the agent's signing key and the relay key, reads the caps, and sends either a `pay` signed by the agent or a held `payLarge` request. A `Budget` contract, whitelisted as the only target of both functions, checks the merchant list, the caps and repeated order ids.

## How it uses Bloxchain

- One governed Account from the official `BasicFactory`, with `@bloxchain/sdk` 2.0.2 and `@bloxchain/contracts` 2.0.0.
- Four actors with split authority: owner, relay (broadcaster), a custom `AGENT_ROLE` and a custom `APPROVER_ROLE`.
- `REGISTER_FUNCTION` and target whitelists: `pay` and `payLarge` may call `Budget` only. `payLarge` is registered without the one-step actions, so it can only enter as a held request.
- Review-before-settle: the held request is approved or cancelled by a signed meta-transaction, which takes effect before the one-day time lock ends.

## Evidence

- Base Sepolia transactions: **to be added** after the owner's run. `make budget_testnet_links` generates the table from the run record.
- Before that run: forge tests (every line and branch of `Budget` and `DemoToken`), the three outcomes on local Anvil, and the full Base Sepolia scripts against an Anvil fork of Base Sepolia with the official contracts. Nothing has been sent to a public network yet.
- A payment refused by `Budget` mines as a successful outer transaction with a FAILED inner record (`TransactionEvent` and `TxExecutionResult` in the account's logs). The README explains how to read it.
- One request that the account itself refuses is sent on purpose, so that a failed transaction exists: the agent signs a 500 DUSD `payLarge` to settle in one step, skipping the hold, and the relay sends it straight to the account, bypassing the wallet service. On the Base Sepolia fork it was mined as reverted with `NoPermission`, which names the relay as the caller because `payLarge` has no one-step action, and the merchant received nothing. Whether public Base Sepolia mines it is checked by the owner's run.

## Not done yet

Update this list before submitting.

- The approval Bot. Held payments are announced in the wallet service's log, and the run script signs decisions with the approver key.
- The demo shop.
- An OpenBot agent calling the wallet service.

## What is new, what is reused

The repository started from the participant's TypeScript template, whose tooling is described in `docs/development.md`. Bloxchain's contracts and SDK and viem are used as published. The `Budget` contract, the account configuration, the wallet service and the Base Sepolia scripts were written from 2026-12-05 for this submission. An earlier verified-work market in `demo/` predates this direction and is not part of the submission. Confirm the event's rule on existing code before claiming prize eligibility.

## AI use

ChatGPT assisted with the earlier verified-work market, its tests and its submission copy. Claude (Claude Code) investigated the agent options (Muse, then OpenBot) and wrote the `Budget` contract, the wallet service, the scripts, the tests and the documents of this phase. The participant chose the direction, the agent and the prize, reviewed the work, and runs the public transactions with their own keys. Add any further human or AI contribution before submitting.

## Demo video outline (2 to 4 minutes)

1. The problem and the four actors (30 s).
2. The account on Base Sepolia, minted from the official `BasicFactory` (20 s).
3. Allowed: a payment within the caps settles at once; open the transaction (30 s).
4. Held: a 500 DUSD payment is held; the approver approves it and it settles before the time lock; a second one is cancelled; the agent's own approval is refused. Then open the failed transaction: a 500 DUSD `payLarge` in one step, signed by the agent and sent by the relay, refused with `NoPermission` (70 s).
5. Rejected: a payment to an unlisted merchant. Show the explorer transaction next to the run output, which decodes the account's record as `FAILED (UnknownMerchant)`; the explorer alone shows a successful outer transaction (40 s).
6. What the chain enforces and what is still off chain (20 s).

## Submission checklist

- [ ] Confirm the deadline, the track rules and the treatment of existing code on the event site.
- [ ] Run the Base Sepolia setup, the payments and the refused request, and add the generated table to the README.
- [ ] Merge the open pull requests so that the default branch holds this work: [repository](https://github.com/susumutomita/AgenticMarkets).
- [ ] Record a 2–4 minute video, at least 720p, with a teammate's real voice.
- [ ] Submit the [Bloxchain Builder Feedback Form](https://forms.gle/DKkTisEkeEeh7nay7) with the repository URL and the link to `FEEDBACK.md`, and note its completion in the write-up.
- [ ] Update "Not done yet" and this draft, then submit on the event dashboard.
