# Base Sepolia run output, 2026-12-06

Printed by `make budget_testnet_setup`, `make budget_testnet_run` and `make budget_testnet_refuse` with `BUDGET_SEND=1`. The command prints addresses, links and statuses only; the keys never reach the output.

```text
mint: https://sepolia.basescan.org/tx/0x3b1f68d3495e57af0c7563fbd5c90c0911c7eb916a995e05235de6ae30eb25d2
token: https://sepolia.basescan.org/tx/0x1e455bf0cdf6cbc0410bdbeb6da7580aa71ee0c77f743be7ec5aa47224ca698c
budget: https://sepolia.basescan.org/tx/0x8d01e52913e13c4abb0145f0875242b51d0559e6980a4537f09f1f4253f86b5e
account: https://sepolia.basescan.org/address/0xfc6fD1f1E63b66D6334C450817D5c9aE564966B9
configure-1: https://sepolia.basescan.org/tx/0x6339d602f81e28917845b76a5087b485043e431ea5df2810df9a6239b5f77cec
configure-2: https://sepolia.basescan.org/tx/0x6c3c9ae102cbbbb73838098d4e7eb4943477b06cc036a8a1e8dd23350d2cac5e
configure-3: https://sepolia.basescan.org/tx/0xc1955333721d39e796011ae56d095d568b811544f58e199172f22c98609cfabb
configure-4: https://sepolia.basescan.org/tx/0x76f02f68a058359afa36edd10da40db7a9598aa8fd5148200d194caa27093fff
configure-5: https://sepolia.basescan.org/tx/0x46b7461047a5557f1d216f323021b678fa08d750f73ebf5e2fd320c10c3a1472
allowance: https://sepolia.basescan.org/tx/0xb735e6ba072eabcf84cf2b1d774278985f533b63a7181206449d29ba5b59421f
Recorded in demo/bloxchain/deployments/base-sepolia.json
Wallet service settings (no keys):
WALLET_RPC_URL=https://sepolia.base.org
WALLET_CHAIN_ID=84532
WALLET_ACCOUNT=0xfc6fD1f1E63b66D6334C450817D5c9aE564966B9
WALLET_BUDGET=0x472906dbbe1c9da3bfeb018e04fa40af6e83dfab
WALLET_TOKEN=0x3ecef41c0c732088a7be52959ec791af1e5aa878
WALLET_FROM_BLOCK=68125605
immediate: COMPLETED https://sepolia.basescan.org/tx/0x185e3c75d92d67be0cc73f8ac8b5f467e27babc43f8a3a4f2bc9cd1e7069bd56
largeHeld: PENDING https://sepolia.basescan.org/tx/0x8f87997b33c106dcb298d16bc2882bad6ee5ecd0651cfb9c3161144253033de1
largeApproved: COMPLETED https://sepolia.basescan.org/tx/0x65432fc861e12cf9e9af343aa89fb2767447be38848195dc6bb50cbfae0e60a9
cancelHeld: PENDING https://sepolia.basescan.org/tx/0xa36fb448a4159edab8b86138e90bf974c7f3136836525d376567dd6a226b2089
cancelled: CANCELLED https://sepolia.basescan.org/tx/0x68e887cd7fd9aa30ca67d5cfe3f3b5b3f2ed6fad3be4dea715890112a804fe28
agentSignedHeld: PENDING https://sepolia.basescan.org/tx/0xaf4fa70fa163b53c4796beefc4ad1c443cf3f612a6937d00c9c6b3631b6b57ec
agentSignedHoldCancelled: CANCELLED https://sepolia.basescan.org/tx/0x01eda5c2d23f2d99218e8644e5f1239a2eec6b75f11ed0e022494583fb8973d5
unknownMerchant: FAILED (UnknownMerchant) https://sepolia.basescan.org/tx/0x98f5ea153ee8dad86677b9abe268ee04369572ca9069efb371c80174cf53efb9
unknownMerchantLarge: FAILED (UnknownMerchant) https://sepolia.basescan.org/tx/0x47b3b0d9ca79db79fe17c71074a240e8eae5e64be40455d4bebbc8e13780e892
Recorded in demo/bloxchain/deployments/base-sepolia.json
Not sent, refused before sending: {"agentTokenDecides":403,"agentSignedApproval":"SignerNotAuthorized"}
agentSkipsHold: sent https://sepolia.basescan.org/tx/0x3b9889f3a4f46892d3577e483ae380c3ac27d84cc404e75aa3ba7e98b4fd77af
agentSkipsHold: REVERTED (NoPermission) https://sepolia.basescan.org/tx/0x3b9889f3a4f46892d3577e483ae380c3ac27d84cc404e75aa3ba7e98b4fd77af
Recorded in demo/bloxchain/deployments/base-sepolia.json
```
