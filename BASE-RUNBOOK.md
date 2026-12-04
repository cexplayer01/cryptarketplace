# BASE-RUNBOOK — opening Cryptarketplace on Base

The public layer of the design (DESIGN.md layer 3): the same contracts
that run on the local prototype chain (id 76140) go live on Base, and the
full giveaway history carries forward, checkable against the hash-chained
ledger and the anchors planted before opening.

**No real key ever appears in a file in this repo.** The deployer key and
RPC URL come from the environment at run time. The deploy script
(`script/DeployBase.s.sol`) refuses Base mainnet (8453) unless
`CONFIRM_MAINNET=true` is set in the environment.

## 0. Preconditions (any chain)

- [ ] Foundry installed (`forge`, `cast`, `anvil` on PATH).
- [ ] `forge install OpenZeppelin/openzeppelin-contracts && forge build` clean.
- [ ] A deployer wallet funded on the target chain (Sepolia ETH for the
      rehearsal; a small amount of ETH for mainnet gas).
- [ ] Environment set (PowerShell: `$env:NAME = 'value'`; POSIX: `export NAME=value`):
  - `BASE_RPC_URL` — RPC endpoint for the target chain.
  - `DEPLOYER_KEY` — deployer private key. Environment only, never a file,
    never chat, never committed.
  - `CM_OWNER` — the address that will own the token and the faucet.
    Use the governed/multisig arrangement when it is ready; do not open
    with a hot single key by default.
  - `CM_DRIP` (whole DUST, default 10), `CM_COOLDOWN` (seconds, default 3600).

## 1. Rehearsal — Base Sepolia (chain id 84532)

1. Point `BASE_RPC_URL` at a Base Sepolia endpoint; confirm the chain:
   `cast chain-id --rpc-url $BASE_RPC_URL` → `84532`.
2. Deploy (no CONFIRM_MAINNET needed — the guard only blocks 8453):
   ```sh
   forge script script/DeployBase.s.sol --rpc-url $BASE_RPC_URL \
     --broadcast --private-key $DEPLOYER_KEY
   ```
3. Record the token and faucet addresses from
   `broadcast/DeployBase.s.sol/84532/run-latest.json`.
4. Fund the faucet: mint to it from the owner
   (`cast send <token> 'mint(address,uint256)' <faucet> <amount> …`),
   then claim a drip from a second wallet (`cast send <faucet> 'claim()' …`)
   and confirm both balances with `cast call … 'balanceOf(address)(uint256)'`.
5. Carry the giveaway history forward (see §3) against the rehearsal
   deployment and generate a ledger for it with `gen-ledger.mjs`
   (`RPC_URL` pointed at Sepolia), proving the whole pipeline off-mainnet.

## 2. Mainnet — Base (chain id 8453)

Do not start this section until the Sepolia rehearsal has passed end to
end and the ledger it produced verifies.

- [ ] James's explicit go for the opening (this is a launch, not a test).
- [ ] `cast chain-id --rpc-url $BASE_RPC_URL` → `8453`.
- [ ] `CONFIRM_MAINNET=true` set in the environment (the script refuses
      8453 without it — that refusal is the guard working, not an error).
- [ ] `CM_OWNER` is the intended long-term owner (governed arrangement if
      ready), NOT the deployer hot key unless that is a recorded decision.
- [ ] Deployer funded with enough ETH for two contract deploys plus the
      funding mint, with headroom.
- [ ] Deploy with the same command as §1. Save the broadcast file.
- [ ] Fund the main faucet from the premine allocation per the opening
      plan; keep the remaining faucets' funding as separate, recorded
      transfers (the ledger reconciles them; unexplained mints are what
      the reconciliation exists to catch).

## 3. Giveaway-history carry-forward

The local chain's history does not move on-chain; it carries as *proof*:

1. Freeze the final local ledger: run `gen-ledger.mjs` against the local
   chain one last time; note its SHA-256 and head block.
2. That ledger and every snapshot stay published (site + repo). The
   snapshot hash chain is the bridge: the first Base-era ledger links
   back to it by hash (its `prevLedgerSha256` ancestry is the local
   chain's chain of snapshots, mirrored in the repo under `snapshots/`).
3. Publish a short opening note (site + repo README update) naming: the
   final local ledger hash, the Base token contract, the Base faucet
   contract(s), and the block the Base deployment landed in. Anyone can
   then walk: local drips → final local ledger → its hash in the opening
   note → Base contracts → Base-era ledgers.
4. From opening day, `gen-ledger.mjs` runs against Base (RPC_URL env)
   and the daily pipeline publishes Base-era ledgers the same way.

## 4. Post-deploy verification (both chains)

- [ ] `cast call <token> 'totalSupply()(uint256)'` and
      `'owner()(address)'` match the plan.
- [ ] Faucet: `cast call <faucet> 'token()(address)'` is the new token;
      `'dripAmount()(uint256)'` and `'cooldown()(uint256)'` match
      CM_DRIP / CM_COOLDOWN.
- [ ] One real claim from a fresh wallet; the Drip event is in the
      faucet's logs.
- [ ] A ledger generated against the deployment verifies with
      `verify-ledger.mjs` (hash chain + reconciliation PASS).
- [ ] Contract addresses, chain id, deploy block, and the final
      local-ledger hash recorded in the opening note and in STATE.md.
- [ ] Deployer key rotated/retired per the custody rules if it was a
      one-purpose key; keys never enter the repo, the ledger, or chat.
