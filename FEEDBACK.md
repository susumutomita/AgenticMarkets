# Bloxchain Builder Feedback

AgenticMarkets is testing whether a buyer can fund work while the authority to verify and the authority to broadcast are separate. The governed account is intended to enforce which reward contract may receive a settlement call. The reward contract itself restricts the recipient, price and number of payouts; a selector whitelist alone does not give those guarantees.

- A factory-created account gives a repeatable starting point for reviewers. Printing the factory lineage alongside the transaction links would make demos easier to verify.
- The documentation separates a registered selector, its allowed target and the actual role grants. A single SDK preflight that showed all three, plus a decoded explanation of missing permissions, would make onboarding simpler. In our local run, the same unlisted-target call produced an unrelated permission error until the simulation was explicitly sent from the relay address.
- An indexed transaction receipt and the account's recorded inner status answer different questions. Making a strict inner-status check easy to use is valuable when showing evidence of a rejected or failed settlement.

This feedback comes from local Anvil with the published SDK 2.0.2 and contracts 2.0.0. It does not claim a public deployment, testnet transaction, feedback-form submission, or prize qualification.
