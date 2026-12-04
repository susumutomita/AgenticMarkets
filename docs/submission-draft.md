# ProofDesk — Agentic Markets submission draft

**Short description.** Hire agents for work you can verify. Release a reward only after a separate verifier checks the actual delivery.

## The problem and the demo

A distributed operations team orders a weekly report configuration from a worker agent. The buyer needs the same UTC schedule and the correct contact, and can spend no more than its budget. A message saying “done” is not evidence that the handoff is ready.

ProofDesk turns that brief into a work order. In the browser, select a UTC or PST delivery, set the buyer's cap, and verify and settle. The decision is made against the delivered configuration. A valid delivery earns 125 demo credits; an invalid delivery refunds the buyer; an above-budget quote never starts. The work order, resulting balances and Ed25519-signed evidence are inspectable.

## Where Bloxchain matters

The separate Bloxchain proof uses a factory-minted governed account with distinct verifier (signer) and relay (execution) roles. The account permits a transfer call to the listed reward contract. That contract binds the accepted artifact hash, recipient and price and allows exactly one payout. The allowed transaction pays 125 non-redeemable test credits; the same governed account rejects the unlisted target and its payout remains zero. We check the SDK's inner result as well as the chain receipt and balances.

The **time-zone rejection and refund** are application verification and the SQLite ledger. The **unlisted destination rejection** is an EVM result. The browser's local proof runs actual transactions against Anvil, not public Sepolia. The worker and buyer are rule-based for this task; model inference and open-ended grading are not in the implementation.

## What's new during the hackathon

The initial public starter supplied repository tooling and guardrails. The work order, verification and settlement, Bloxchain SDK path and browser demo were built during the event. The first implementation, governed-account work, and product experience are tracked separately in Git.

## Links and remaining submission evidence

- Source: https://github.com/susumutomita/AgenticMarkets
- Setup and limitations: [demo README](../demo/README.md)
- Sponsor feedback: [FEEDBACK.md](../FEEDBACK.md)
- Public testnet account, allowed and rejected transaction URLs: **not yet verified; do not use local hashes here**.
- Demo link: attach the final 2–4 minute video for the selected entry.
- ParticleCS feedback form: **not yet submitted**. Only select the partner award after its public testnet evidence and required form are complete.

A separately packaged browser-only preview is available for judging after it
is published to an audience that can open it. It validates and settles in
browser memory, and its signing keys live in that browser. Use the local
Bloxchain execution or public testnet receipts, not the browser preview, as
evidence of onchain governance.

## TenkaCloud authoring pilot

ProofDesk now has a concrete first buyer: the TenkaCloud course author. In
the new pilot, a declarative private-subnet challenge is delivered against a
separate buyer order. ProofDesk launches a digest-checked local Simulator,
runs the AWS SDK against it, and signs the score and cleanup result. Both a
valid and a plausible-but-wrong delivery are tested, and only the valid
delivery is paid in the local ledger. See [pilot setup](../demo/tenkacloud/README.md).

**Existing dependency and new work.** TenkaCloud Simulator existed before the
event. The authoring pilot calls its public local EC2 APIs; the submission
does not claim the simulator itself as new. The order/verification adapter,
receipts and settlement are new. The track and prize eligibility for this
use of an existing public dependency must be confirmed before selecting a prize.

**AI disclosure.** ChatGPT assisted the ProofDesk prototype, implementation,
tests, draft copy and initial private preview. The participant contributed the
prize research commit, directed the project, and approved using TenkaCloud as
the first buyer workflow. The present author delivery is an illustrative
sample, not a claim of an autonomous AI run. The previous private AI-narrated
preview must not be uploaded; use human narration for the submitted video.
