# Bloxchain Builder Feedback

AgenticMarkets gives an AI agent a budget account on a Bloxchain governed Account. Payments within the caps settle on the agent's signature, larger ones are held until an approver signs, and payments to unlisted merchants fail on chain. A separate `Budget` contract, whitelisted as the only target of the payment functions, holds the merchant list and the caps.

Each point says where we saw it: local Anvil with the npm artifacts, an Anvil fork of Base Sepolia with the official deployment, or read-only calls to a public RPC.

## What worked well

- **Signed approval before the time lock** (local Anvil, Base Sepolia fork). A role granted `SIGN_META_APPROVE` on `payLarge` settles a held request at once, and `SIGN_META_CANCEL` cancels it at once. This is what makes review-before-settle practical with the one-day minimum time lock. We found it by experiment; stating it next to the time-lock minimum in the documentation would save others the test.
- **A narrow approver role** (local Anvil). A custom `APPROVER_ROLE` with only approve and cancel signing on one function cannot add a whitelist target (`SignerNotAuthorized`). This gave us a key that a chat Bot can hold without being able to change the rules.
- **No role can skip the hold** (local Anvil). Registering `payLarge` without the request-and-approve actions means it can only enter as a held request; the one-step attempt fails with `NoPermission`.

## What slowed us down

- **Outer success, inner failure** (local Anvil, Base Sepolia fork, public Base Sepolia). A call that the target refuses still mines as a successful transaction, and the account records it as FAILED. `readInnerOutcomes` and `assertInnerSuccess` answer the right question. On public Base Sepolia, BaseScan shows such a payment as Success with the note "Although one or more Error Occurred [execution reverted]", but not which rule refused it (`UnknownMerchant`); that is only in the account's logs. A documented way to show the inner status next to explorer links would help demos and reviewers. By contrast, a call the account itself refuses reverts outright, and BaseScan shows the error decoded: "Fail with error 'NoPermission (caller=…)'".
- **Reading a record needs a role holder** (local Anvil). `getTransaction` through a reader with no caller address reverted with `NoPermission(0x0)`. Reading as the relay or the approver works. Saying which views are role-gated, and that the SDK reader needs a `from` address, would help.
- **Guard batch gas** (local Anvil, Base Sepolia fork). With `GAS_ENVELOPE.guardConfigBatch` (1,000,000) as both limits, a batch of two `REGISTER_FUNCTION` and two whitelist additions reverted after 970,903 gas, which we read as running out of gas. On the Base Sepolia fork, our batch of three registrations and three whitelist additions used 2,935,687. A per-action estimate, or a note that the envelope covers small batches only, would help.
- **Amount limits** (source and local Anvil). `BasicAccount` has no function to set hooks, so per-payment and per-period caps need their own contract. A documented pattern for amount limits on the official account would help agent builders, who all need one.
- **Gas on forks** (read-only public RPC, Anvil 1.5.1 fork). The official file notes about 76.7M gas for a Sepolia mint. An Anvil fork of Sepolia mints for about 16M, while `eth_estimateGas` on public Sepolia returns 77,348,468, so tests on a Sepolia fork give misleading gas. On Base Sepolia, an `eth_call` of the mint failed with a 16.5M gas limit and succeeded with 16.7M, close to the 16,777,216 cap; there is little headroom.
- **Simulating from the relay** (local Anvil). The same unlisted-target call produced an unrelated permission error until the simulation was sent from the relay address.
- **Factory lineage in demos**. Printing the factory and the clone event next to the transaction links would make demos easier to verify.

This feedback comes from `@bloxchain/sdk` 2.0.2 and `@bloxchain/contracts` 2.0.0, used on local Anvil, on an Anvil fork of Base Sepolia with the official deployment, and on public Base Sepolia, where the account was minted from the official `BasicFactory` and every outcome above was sent on 2026-12-06 (links in the README's Evidence section). The points marked "Base Sepolia fork" held on the public network too. The Bloxchain Builder Feedback Form was submitted on 2026-12-06 with the repository URL and a link to this file.
