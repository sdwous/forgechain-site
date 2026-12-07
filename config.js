// FORGECHAIN — public site configuration.
// All addresses are the canonical mainnet contracts (BSC, chainId 56),
// verified on Sourcify (exact match) and BscScan. Live data on the site is
// read directly from these contracts with eth_call probes — nothing here is
// trusted for display values; the chain is.
window.FORGECHAIN_CONFIG = {
  chainId: 56,
  chainName: "BNB Chain",
  rpc: [
    "https://bsc-dataseed1.bnbchain.org",
    "https://bsc-dataseed.binance.org",
    "https://bsc-dataseed1.defibit.io",
    "https://bsc-rpc.publicnode.com",
    "https://rpc-bsc.48.club"
  ],
  contracts: {
    token: "0xd29e420116d8112f7C43Eed506eB2D4185c7CB42",       // FORGE (ERC-20)
    xpPoints: "0xe1F00B053367EAbDBcCC32e7201a9CeBee48CF3a",    // XP ledger
    presale: "0xFce96CaE968384e14828418b1fb116C3956E78E6",     // Presale
    convertClaim: "0xb0DFBf742FdFC894e369852F546e9eE5847AC36e",// XP -> FORGE conversion claims
    miniDex: "0xE0b0d5e043a0410797D0cd2B17BAC5633CF61322",     // Built-in AMM factory
    missionsHub: "0xAE17A30911037E365860150a7eB7E5139E62d5f2", // Mission claims (check-in / join / post)
    usdt: "0x55d398326f99059fF775485246999027B3197955"         // BSC USDT (18 decimals on BSC)
  },
  explorer: "https://bscscan.com",
  // Locked supply allocation (mirrors the deployed design exactly).
  allocation: [
    { label: "XP conversion bucket", pct: 40, amount: 400000000, holder: "convertClaim" },
    { label: "Presale bucket", pct: 30, amount: 300000000, holder: "presale" },
    { label: "Liquidity reserve", pct: 20, amount: 200000000, holder: null },
    { label: "Operations reserve", pct: 10, amount: 100000000, holder: null }
  ]
};
