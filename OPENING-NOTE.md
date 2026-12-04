# OPENING NOTE — giveaway-history carry-forward

Written for the Base Sepolia rehearsal (2026-12-04), per BASE-RUNBOOK §3.
This note is the bridge anyone can walk: local-era drips -> final local
ledgers -> their hashes, named here -> the Base contracts -> Base-era
ledgers. When the real opening happens, this file is updated in place
with the mainnet deployment and the frozen final hashes.

## The history being carried

**Prototype chain (PC, id 76140)** — where DUST began:
- Final local ledger at the time of writing: SHA-256
  `fc5bb8e1ede6c61943495e112e9183922bc9224e4aa14cc0bdccde447fa2bdb2`
  (hash-chain depth 4; the daily pipeline keeps extending this chain —
  at the actual opening, the ledger is frozen with one final generation
  and THAT hash replaces this one here).
- Witnessed totals at that hash: 1,000,000 DUST minted, 0 burned,
  75 DUST given away in 5 drips across 3 faucets, supply reconciles.
- Published: https://boundedagentharness.com/cryptarketplace-ledger.html
  (snapshots under /cryptarketplace-snapshots/, mirrored in this repo
  under snapshots/).

**Besu chain (VPS, id 76141)** — the governed era:
- Ledger series genesis (hardened deployment): SHA-256
  `5d2758577298b97cde9ef762e7f1d6569f1ecfa873ed1419fe41feb3e2e985`
  (head block 14450).
- Latest generation at the time of writing: SHA-256
  `ad9d2de19ef4f1052b2554220568c41911069f318893694be5af2979fcd6ddd5`
  (head block 14489, chain depth 2).
- Published: https://boundedagentharness.com/cryptarketplace-ledger-besu.html
  (snapshots under /cryptarketplace-snapshots-besu/, mirrored in this
  repo under snapshots-besu/). It witnesses both tokens' reconciliation
  and the deposit <-> mint linkage: 3 deposits logged, 2 consumed by
  governed mints of 250 DUST each, linkage reconciles.

## The Base deployment

**Base Sepolia rehearsal (chain 84532): PENDING — deployer unfunded.**
- Rehearsal deployer (throwaway, testnet only):
  `0xA09679e9607a3A90f7dcd772EAc5f5B8982369e1`
- Token: PENDING. Faucet: PENDING. Deployment block: PENDING.
- Blocker (recorded 2026-12-04): no no-account, scriptable Base Sepolia
  ETH faucet route exists that a fresh throwaway wallet can use —
  Alchemy's faucet requires >= 0.001 ETH on Ethereum mainnet in the
  claiming wallet; Coinbase CDP requires an account; Superchain
  requires sign-in; thirdweb requires account/wallet-connect; QuickNode
  is a browser bot-check flow; ethfaucet.com's claim is UI-driven with
  no public API found in a bounded probe. The rehearsal script
  (item3-rehearsal.ps1, kept with the run record; steps identical to
  BASE-RUNBOOK §1 + §4) is proven end-to-end against a local anvil
  carrying chain id 84532 — deploy, §4 reads, fund, claim all pass.
  Fund the deployer by any route above and the rehearsal completes in
  one run; the addresses and block land here when it does.
- Base mainnet (8453): NOT opened. It stays gated on James's explicit
  go, a completed Sepolia rehearsal, and the standing hardening rule
  (no real value on any chain until a hardening pass has run against
  the exact deployment contracts — HARDENING.md).

## A note for whoever generates the Base-era ledgers

Public Base RPC endpoints cap `eth_getLogs` ranges (sepolia.base.org
is reported at ~200 blocks per request, and the chain is tens of
millions of blocks tall): the PC-era generator's from-genesis scan does
not port directly. Start the Base-era series at the deployment block
and chunk the scan — gen-ledger-besu.mjs already implements the
chunked pattern (4500-block windows for Besu's 5000 cap; shrink the
window to the endpoint's cap). The first Base-era ledger links back to
this note's hashes as its prevLedgerSha256 ancestry.
