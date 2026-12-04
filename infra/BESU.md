# BESU.md — Cryptarketplace Besu node runbook

Single-node Hyperledger Besu permissioned chain (QBFT) on James's VPS box
(root@172.93.51.26). **This is a TEST chain.** Every key used on it is a
PUBLIC, well-known throwaway dev account (Foundry/Anvil defaults) or a
node-identity key generated on the box for this chain only. No real value,
no custody keys, ever.

## Chain facts

| Fact | Value |
|---|---|
| Besu version | v26.11.3 (image `hyperledger/besu@sha256:7d09df61d7d00e32084af11906125cfc5735a0c8925d503064c54141006a6152`) |
| Chain id | **76141** (the PC prototype is 76140 — do not collide) |
| Consensus | QBFT, single validator, block period 2 s |
| Gas | Zero-gas network: genesis `zeroBaseFee: true`, node `--min-gas-price=0`; send txs with gas price 0 |
| EVM level | **London** (genesis forks stop at London). Compile contracts with `--evm-version london` — newer bytecode (PUSH0 etc.) fails on-chain with status 0x0 and all gas burned. Learned the hard way, 2026-12-03. |
| RPC | HTTP JSON-RPC on **127.0.0.1:8545 on the box only** (APIs ETH, NET, QBFT, WEB3). Never published publicly; p2p port 30303 is container-internal only. |
| Docker network | `cryptarketplace-besu-net` — its own bridge network, attached to nothing else. |
| Data | `/data/cryptarketplace-besu/data/` (bind mount, survives container rebuilds) |
| Config | `/data/cryptarketplace-besu/config/genesis.json` + `node-key.priv` (mode 644) |
| Compose | `/data/cryptarketplace-besu/app/docker-compose.yml` (copy in this repo under `infra/`) |
| Validator / node address | `0x5f7430705fc9c559f4bf938cfdf511f1a4dda510` |

## Addresses (chain 76141)

| Role | Address |
|---|---|
| DUST token (Cryptarketplace) | `0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6` |
| Faucet — Main (10 DUST / 3600 s) | `0x610178dA211FEF7D417bC0e6FeD39F05609AD788` |
| Faucet — Daily (25 DUST / 86400 s) | `0xB7f8BC63BbcaD18155201308C8f3540b07f84F5e` |
| Faucet — Rapid (5 DUST / 600 s) | `0xA51c1fc2f0D1a1b8494Ed1FE312d7C3a78Ed91C0` |
| Operator (THROWAWAY test account — Foundry/Anvil dev account #0, public) | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` |
| DepositRegistry (item 8) | `0x959922bE3CAee4b8Cd9a407cc3ac1C251C2007B1` |
| DUSTGoverned — governed DUST (item 8, 2-of-3 signers = anvil dev #0/#1/#2) | `0x68B1D87F95878fE05B998F19b66F4baba5De1aed` |

Notes from the item 8/9 deployments (2026-12-03):
- **CORS:** the compose sets `--rpc-http-cors-origins=https://boundedagentharness.com`
  so the counter app served from that origin can call the RPC through the
  tunnel. It was `none` at first stand-up; the browser app cannot connect
  without an allowed origin (Besu answers `403 CORS Rejected`).
- **Zero-gas fee trap:** forge/cast default fee logic still wants a 1-wei
  max fee, so every transacting account needs a small ETH balance even on
  this zero-gas chain (the genesis funds anvil #0/#1; #2–#4 were funded
  with 10 ETH from #0 during run 2). With cast, pass BOTH `--gas-price 0`
  AND `--priority-gas-price 0` for zero-fee sends from funded accounts.

## Start / stop (on the box)

```bash
cd /data/cryptarketplace-besu/app
docker compose up -d        # start
docker compose down         # stop (chain data persists in /data/cryptarketplace-besu/data)
docker logs -f cryptarketplace-besu
curl -s -X POST -H 'Content-Type: application/json' \
  --data '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' \
  http://127.0.0.1:8545
```

## Rebuild the genesis from scratch (reproducibility)

`infra/qbft-config.json` is the exact input used. On the box:

```bash
docker run --rm -v /data/cryptarketplace-besu/gen:/gen hyperledger/besu@sha256:7d09df61d7d00e32084af11906125cfc5735a0c8925d503064c54141006a6152 \
  operator generate-blockchain-config --config-file=/gen/qbft-config.json \
  --to=/gen/networkFiles --private-key-file-name=key
```

This regenerates `genesis.json` + a fresh node key (a NEW validator address —
the shipped `infra/genesis.json` is the one in production use; regenerating
the config produces an equivalent chain, not the same one).

## Access from the VM (SSH tunnel)

The box is reached through the VM's egress proxy. One command opens a local
forward (VM port 18545 → box 127.0.0.1:8545):

```bash
ssh -i ~/.ssh/id_ed25519 -o StrictHostKeyChecking=accept-new \
  -o "ProxyCommand=python3 $HOME/workspace/vps-migration-2026-11/proxy-connect.py %h %p" \
  -N -L 18545:127.0.0.1:8545 root@172.93.51.26
# then, in another shell:
curl -s -X POST -H 'Content-Type: application/json' \
  --data '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' \
  http://127.0.0.1:18545    # -> 0x1296d (76141)
```

Tested live from the VM on 2026-12-03 (chainId + blockNumber answered
through the tunnel).

## Deploy the contracts (on the box, Foundry in Docker)

Contracts live in `proto/` of this repo (OpenZeppelin v5.7.0 vendored in
`proto/lib`). Deploy script: `proto/script/DeployBesu.s.sol` (deploys the
token, mints the 1,000,000 DUST premine to the operator, deploys the three
faucets, funds each with 100,000 DUST). The Foundry image entrypoint is
`sh -c` — pass the whole command as ONE string. The staged tree must be
world-readable for the container user (`chmod -R a+rX`).

```bash
docker run --rm --network host -v /data/cryptarketplace-besu/app/build/proto:/proto -w /proto \
  ghcr.io/foundry-rs/foundry:latest \
  "forge script script/DeployBesu.s.sol --rpc-url http://127.0.0.1:8545 --broadcast \
   --legacy --with-gas-price 0 --evm-version london \
   --private-key <THROWAWAY anvil account #0 key — public, see Foundry docs>"
```

## Key discipline

- Operator + claim-test accounts are Foundry/Anvil's PUBLIC dev accounts
  (#0 and #1). Their private keys are printed in every Foundry install on
  earth. They are used here BECAUSE they are public: this chain is a test
  harness, and anyone "stealing" them steals nothing.
- The node key (`node-key.priv`) was generated on the box by Besu's operator
  tooling, has never left the box, and only identifies the validator of this
  test chain.
- A production chain gets fresh, non-public keys generated and stored under
  the project's normal custody rules. Nothing on this chain migrates.

## Safety rails on this box

- The box hosts eight production sites behind the Coolify proxy
  (Traefik). **Never recreate `coolify-proxy`** — recreating it drops the
  dynamically attached app docker networks and breaks the sites.
- Besu touches none of that: own container, own network, localhost-only
  port. Site census before/after the 2026-12-03 stand-up: all eight URLs
  HTTP 200, unchanged.
