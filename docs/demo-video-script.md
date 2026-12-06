# Demo video script

Final video: 3 minutes 39 seconds, 1280 by 720, the participant's voice over the recorded footage. The narration below is the version read in the recording. The limits are 2 to 4 minutes, at least 720p, the participant's own voice, no music, no speed-up, and no phone recording. Cut waiting time in editing instead of speeding up.

What to have open before recording:

- The README on GitHub, scrolled to the Architecture diagram: https://github.com/susumutomita/AgenticMarkets
- The README's Evidence section, with the Base Sepolia table.
- The run output: `docs/evidence/base-sepolia-run.txt`.
- Base Sepolia explorer tabs opened from the Evidence table: the account, the mint, the 10 DUSD payment, the 500 DUSD hold and its approval, the unlisted-merchant payment, and the refused one-step `payLarge`.
- `contracts/src/Budget.sol` on GitHub.
- The live dashboard: https://susumutomita.github.io/AgenticMarkets/

## 1. The problem (0:00 to 0:25)

Show: the README title and the three outcomes.

> AI agents need to pay for things. A funded wallet puts everything behind one key, and checks in the agent's own code can be bypassed. Agent Budget Account gives the agent a budget instead, and the chain enforces it.

## 2. Who can do what (0:25 to 0:55)

Show: the Architecture diagram, then the "Who can do what" table.

> There are four actors. The agent holds only an API token. The wallet service holds the agent's key and a relay key. An approver can approve or cancel a held payment, and nothing else. The owner set the rules. It all lives in one Bloxchain governed Account.

## 3. The account on Base Sepolia (0:55 to 1:15)

Show: the explorer page of the account, then the mint transaction from the official BasicFactory, then `Budget.sol` briefly.

> This is the account on Base Sepolia, made by the official Bloxchain factory. Payments may only go to the Budget contract, with a cap of 100 DUSD per payment and 150 per day.

## 4. Allowed (1:15 to 1:35)

Show: the `immediate: COMPLETED` line in the run output, then that transaction on the explorer with the 10 DUSD token transfer.

> First, the agent pays 10 DUSD to a listed merchant. That is within the caps, so it settles at once on the agent's signature.

## 5. Held, approved, cancelled (1:35 to 2:25)

Show: `largeHeld: PENDING` and `largeApproved: COMPLETED` in the run output, then both on the explorer. Then `cancelHeld` and `cancelled`.

> Now the agent wants to pay 500 DUSD. That is over the cap, so it is held on chain. The approver signs, and it settles right away, without waiting for the one-day time lock. A second held payment, 300 DUSD, is cancelled instead, and nothing moves. If the agent tries to approve its own payment, the account refuses it.

## 6. Rejected on chain (2:25 to 3:05)

Show: the "Sent to be refused" row in the Evidence table, then that transaction on the explorer showing the failed status. Then the `unknownMerchant: FAILED (UnknownMerchant)` line.

> What if someone bypasses the service? Here the agent signs 500 DUSD in one step, and it is sent straight to the account. The explorer shows it failed: NoPermission. No role can skip the hold. Payments to unlisted merchants fail too, whatever the amount.

## 7. The live dashboard and what the chain enforces (3:05 to 3:40)

Show: the live dashboard. Enter 500 in the checker and press Check (HELD FOR A HUMAN), then choose "An unlisted address" (REJECTED ON CHAIN). Scroll to the transaction list.

> This dashboard reads the account live. 500 DUSD to the listed merchant: held for a human. To an unlisted address: rejected on chain. The agent can pay on its own, but only inside rules the chain enforces, and a human decides anything bigger. Thanks for watching.

## Recording the voice-over on macOS

The footage (`video/demo-footage.mp4`, not committed) was recorded from the real pages: the slides, Base Sepolia explorer pages of this run, the run output, and the live dashboard. Only the voice is missing, and it must be the participant's own.

1. Open iMovie, create a new movie, and drag `video/demo-footage.mp4` onto the timeline.
2. Click the microphone button under the viewer (Record Voiceover), choose your microphone, and press the red button.
3. Read the sections above as the scenes play. If a take goes wrong, delete the voiceover clip and record it again.
4. File > Share > File, resolution 1080p or 720p. The result is 3 minutes 40 seconds, within the 2 to 4 minute limit.
5. Upload it on the ETHGlobal dashboard (Project > Video).
