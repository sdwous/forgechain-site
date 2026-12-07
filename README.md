# FORGECHAIN — official site

Static site for the FORGECHAIN project (FORGE token, BNB Chain): open XP
airdrop + fixed-price presale. Live at https://forgechain.pages.dev

All live values are read directly from the on-chain contracts with batched
eth_call probes (no backend, no event-log scanning). Contract addresses live
in `config.js`. Wallet actions use the injected provider on chain 56.

Contracts (BSC mainnet, source-verified):
- FORGE token: 0xd29e420116d8112f7C43Eed506eB2D4185c7CB42
- XPPoints: 0xe1F00B053367EAbDBcCC32e7201a9CeBee48CF3a
- Presale: 0xFce96CaE968384e14828418b1fb116C3956E78E6
- ConvertClaim: 0xb0DFBf742FdFC894e369852F546e9eE5847AC36e
- MiniDEX: 0xE0b0d5e043a0410797D0cd2B17BAC5633CF61322
