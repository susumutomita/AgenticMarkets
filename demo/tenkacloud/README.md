# ProofDesk lab acceptance pilot

This new adapter uses a previously existing public TenkaCloud Simulator binary
as the buyer's test environment. ProofDesk is the new project. This is a
standalone work-order pilot, not a change to TenkaCloud or an official
TenkaCloud Challenge package. The checked-in worker delivery is a sample;
the harness itself does not call an LLM. An external author can prepare a new
delivery from the [worker brief](worker-brief.md) without setting the decision.

Buyer criteria in `work-order.json` are authoritative. The author delivers
declarative JSON; their proposed reference action does not serve as the grading
rule. The verifier launches a digest-checked simulator on loopback with a fresh
SQLite instance. It actually creates and reads EC2 VPC and subnet objects
through boto3. No real AWS calls or credentials are used.

```sh
python3 -m venv /tmp/proofdesk-python
. /tmp/proofdesk-python/bin/activate
python3 -m pip install -r demo/tenkacloud/requirements.txt
node demo/tenkacloud/settle.mjs --simulator /path/to/tenkacloud-simulator --sha256 EXPECTED_SHA256 --python "$(command -v python3)"
```

The ordinary sample goes 0 → 0 → 100, verifies cleanup, and releases 125 test
credits in the ProofDesk SQLite demo. A valid JSON delivery proposing a different
`solutionCidr` in the practice VPC goes 0 → 0 → 0 and is refunded. A budget under 125
does not launch the simulator. A verifier error is not an accepted delivery.

The verifier records actual read-back scores and cleanup and binds the SHA-256
of the buyer order, worker delivery, and simulator binary to signed evidence.
The test operator controls the runnable simulator and digest. This is not
participant-console acceptance, deployment into the TenkaCloud problem
catalog, a production service, or public testnet evidence. The separate
Bloxchain demonstration still needs a public deployment for prize entry.

For a deterministic replay of accepted delivery, wrong delivery, invalid budget
reservation, receipt signatures and balances, run:

```sh
node demo/tenkacloud/replay.mjs /path/to/tenkacloud-simulator EXPECTED_SHA256 "$(command -v python3)"
```

### Governed test-credit settlement

With the [Bloxchain dependencies, local Anvil and compiled reward contract](../README.md#run-the-bloxchain-browser-path) ready, run:

```sh
node demo/bloxchain/run-tenkacloud.mjs \
  --simulator /absolute/path/to/tenkacloud-simulator \
  --sha256 VERIFIED_SHA256 --python /absolute/path/to/venv/bin/python
```

The command runs the real SDK verification before it connects to the local chain. On acceptance, the receipt's raw delivery SHA-256 becomes the onchain reward contract's `acceptedArtifactHash`. Check the printed transaction IDs and final worker balances. The contract limits payout; it does not inspect the Simulator or independently certify the offchain verdict.

Pass `--delivery demo/tenkacloud/wrong-delivery.json` to check the rejected delivery, or `--budget 124` to check the cap. Both return before contacting Anvil. These are distinct from the separate Bloxchain guard rejection of an unlisted payout target after a valid delivery. These are non-redeemable test credits, not real funds.

Run the checked acceptance replay on a fresh local Anvil process by substituting
`demo/bloxchain/verify-tenkacloud.mjs` for the runner path, with the same flags and
the default delivery and budget.
