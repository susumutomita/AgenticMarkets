# Demo video script

Target length: about 3 minutes 40 seconds. The footage is recorded already (`make` is not needed): play it and read each section while its scene is on screen. The limits are 2 to 4 minutes, at least 720p, the participant's own voice, no music, no speed-up, and no phone recording. Cut waiting time in editing instead of speeding up.

What to have open before recording:

- The README on GitHub, scrolled to the Architecture diagram: https://github.com/susumutomita/AgenticMarkets
- The README's Evidence section, with the Base Sepolia table.
- The run output: `docs/evidence/base-sepolia-run.txt`.
- Base Sepolia explorer tabs opened from the Evidence table: the account, the mint, the 10 DUSD payment, the 500 DUSD hold and its approval, the unlisted-merchant payment, and the refused one-step `payLarge`.
- `contracts/src/Budget.sol` on GitHub.
- The live dashboard: https://susumutomita.github.io/AgenticMarkets/

## 1. The problem (0:00 to 0:25)

Show: the README title and the three outcomes.

> AI agents that run errands need to pay for things. If you give an agent a funded wallet, one key controls everything. If you check its spending in its own code, the check can be bypassed. And if a human approves every payment, why have an agent? Agent Budget Account gives the agent a budget instead of a wallet, and the chain enforces it.

## 2. Who can do what (0:25 to 0:55)

Show: the Architecture diagram, then the "Who can do what" table.

> There are four actors. The agent holds only an API token for a wallet service. The service holds the agent's signing key and a relay key. An approver, meant for a chat bot, can approve or cancel a held payment and nothing else. And the owner set up the rules. All of this lives in a Bloxchain governed Account.

## 3. The account on Base Sepolia (0:55 to 1:15)

Show: the explorer page of the account, then the mint transaction from the official BasicFactory, then `Budget.sol` briefly.

> Here is the account on Base Sepolia, minted from the official Bloxchain factory. The owner registered two payment functions and whitelisted one contract, Budget, as their only target. Budget holds the merchant list and the caps: 100 DUSD per payment and 150 per day.

## 4. Allowed (1:15 to 1:35)

Show: the `immediate: COMPLETED` line in the run output, then that transaction on the explorer with the 10 DUSD token transfer.

> First, the agent pays 10 DUSD to a listed merchant. That is within both caps, so it settles at once on the agent's signature. Here is the transfer on chain.

## 5. Held, approved, cancelled (1:35 to 2:25)

Show: `largeHeld: PENDING` and `largeApproved: COMPLETED` in the run output, then both on the explorer. Then `cancelHeld` and `cancelled`.

> Now the agent wants to pay 500 DUSD. That is over the cap, so the service cannot settle it. It files a held request on chain, and it waits. The approver signs an approval, and it settles right away, without waiting for the one-day time lock. A second held payment, 300 DUSD, is cancelled by the approver instead, and nothing moves. And if the agent tries to approve its own held payment, the account refuses the signature, so the service never even sends it.

## 6. Rejected on chain (2:25 to 3:05)

Show: the "Sent to be refused" row in the Evidence table, then that transaction on the explorer showing the failed status. Then the `unknownMerchant: FAILED (UnknownMerchant)` line.

> What if someone bypasses the service? Here the agent signs a 500 DUSD payment to settle in one step, and the relay sends it straight to the account. The account reverts it: NoPermission. No role is allowed to skip the hold, so the transaction failed on chain. Payments to merchants that are not on the list fail too, whatever the amount. Budget refuses them inside the account, and the account records the payment as failed with UnknownMerchant.

## 7. The live dashboard and what the chain enforces (3:05 to 3:40)

Show: the live dashboard. Enter 500 in the checker and press Check (HELD FOR A HUMAN), then choose "An unlisted address" (REJECTED ON CHAIN). Scroll to the transaction list.

> This dashboard reads the account on Base Sepolia live. Ask it about a 500 DUSD payment: it would be held for a human. To an unlisted merchant: rejected on chain. And every transaction above is checked against the chain when the page loads. The agent can pay on its own, but only inside rules the chain enforces, and a human decides anything bigger. Everything here is on Base Sepolia, and the README links every transaction. Thanks for watching.

## Recording the voice-over on macOS

The footage (`video/demo-footage.mp4`, not committed) was recorded from the real pages: the slides, Base Sepolia explorer pages of this run, the run output, and the live dashboard. Only the voice is missing, and it must be the participant's own.

1. Open iMovie, create a new movie, and drag `video/demo-footage.mp4` onto the timeline.
2. Click the microphone button under the viewer (Record Voiceover), choose your microphone, and press the red button.
3. Read the sections above as the scenes play. If a take goes wrong, delete the voiceover clip and record it again.
4. File > Share > File, resolution 1080p or 720p. The result is 3 minutes 40 seconds, within the 2 to 4 minute limit.
5. Upload it on the ETHGlobal dashboard (Project > Video).
