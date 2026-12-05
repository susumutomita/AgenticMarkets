# ProofDesk: Pay for a playable cloud exercise

**Short description.** ProofDesk tests a cloud exercise before paying the author. Its first buyer is TenkaCloud: a new exercise only earns a reward if an independent check proves that the right action solves it and that the environment can be cleaned up.

## The problem

AI can draft an exercise in minutes. A TenkaCloud course author still has to run it, try both wrong and right answers, and clean up before deciding whether it is usable. As more exercises are commissioned, that manual review becomes the bottleneck. A message saying “done” is not proof.

## What we built and verified

The buyer sets the required subnet, the environment and a spending cap. The author submits a description and a reference action as declarative JSON; they cannot set the grading rule or approve payment. ProofDesk launches a fresh instance of the real TenkaCloud Simulator, uses the AWS SDK against loopback, then signs a receipt tied to the buyer order, the delivery and the exact Simulator executable.

| Delivery | Native SDK readback | Local test credits paid to the worker |
| --- | --- | ---: |
| Valid reference subnet | Starts at 0, wrong action still 0, correct action 100, cleanup verified | 125 |
| Wrong reference subnet | Still 0 after the proposed solution, cleanup verified | 0; buyer refunded |
| Quote above the cap | Does not start the Simulator | 0 |

Try the [pilot and replay](../demo/tenkacloud/README.md). The checked-in author delivery is a sample, not evidence of live model inference. The pilot is not a native TenkaCloud Challenge catalog publication, a participant-console flow or a public-chain payment.

## What the blockchain adds

When the buyer and author do not share a trusted operator, onchain rules can limit where and how a relayer spends. The [governed TenkaCloud runner](../demo/tenkacloud/README.md#governed-test-credit-settlement) calls the real verifier before connecting to local Anvil. A valid submission's raw delivery SHA-256 is recorded in the reward contract, and a Bloxchain-governed payout transfers 125 non-redeemable test credits. The same run confirms that an unlisted payout target reverts and receives zero. An invalid submission or a quote above the cap never reaches the chain. The chain enforces payout policy, not the offchain verdict; this is not public-chain evidence.

## What is new, what is reused

The repository starter provided tooling. TenkaCloud Simulator was an existing public project and is used as the execution environment. The ProofDesk work order, separate grading adapter, signed receipt, local settlement and Bloxchain proof were built during the event. Confirm the selected track and the event’s treatment of the existing dependency before claiming prize eligibility.

ChatGPT assisted with implementation, tests, submission copy and the private preview. The participant supplied the prize research commit and directed the choice of TenkaCloud as the first buyer workflow. Document any additional human and AI contributions before submission. Do not submit the AI-narrated private preview.

## Submission checklist

- Source: [public implementation branch](https://github.com/susumutomita/AgenticMarkets/tree/feat/verified-work-market).
- Demo: record a 2–4 minute, at least 720p video with a teammate’s real voice.
- ParticleCS: before selecting it, verify a governed account and both the allowed and rejected actions on an officially supported public network. Supply explorer links and submit [the sponsor feedback form](https://forms.gle/DKkTisEkeEeh7nay7); see [FEEDBACK.md](../FEEDBACK.md).
- Local Anvil shows the same delivery digest in the verifier proof and the reward contract, and records both the approved payout and the reverted unlisted payout. Repeat on an official public testnet before claiming ParticleCS eligibility.
- Public transaction evidence, sponsor form and dashboard submission: **not completed**.
