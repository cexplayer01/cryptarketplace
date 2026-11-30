# Run your own DUST faucet

Cryptarketplace is designed so no one can shut it down — and that includes
the giveaway. One faucet is a single point of failure. Many faucets, run
by many people in many places, are not. If you hold DUST, you can run a
faucet. This kit is everything you need.

## What a faucet is

A small contract that gives away a fixed drip of DUST to any wallet that
asks, with a per-address cooldown so one person can't drain it. Every
drip is a permanent public event — giveaways are provable, not promised.

## What you need

- Access to a Cryptarketplace chain node (your own, or a counter's).
- A wallet of your own (see `../wallet-kit`) holding a little chain gas.
- Some DUST to give away. Faucets are funded by transfer: ask the
  operator for a grant, or buy/receive DUST from any holder. A faucet
  funded with dust you were given is still your faucet — you own the
  contract and set its rules.

## Deploy yours (10 minutes)

```sh
forge install OpenZeppelin/openzeppelin-contracts   # MIT
forge build
CM_TOKEN=<DUST contract address> \
CM_OWNER=<your wallet address> \
CM_DRIP=<drip in wei, e.g. 10000000000000000000 = 10 DUST> \
CM_COOLDOWN=<seconds between claims per address, e.g. 3600> \
forge script script/FaucetDeploy.s.sol \
  --rpc-url <your node> --broadcast --private-key <your key>
```

Then fund it: send DUST to the faucet contract address with any wallet,
exactly like sending to a person.

## Get listed

Send your faucet's address, drip, and cooldown to the ledger keeper and
it joins the public registry — the giveaway ledger at
boundedagentharness.com/cryptarketplace-ledger counts every registered
faucet's drips. Being listed is optional; an unlisted faucet still works
and still can't be switched off by anyone but you.

## Your keys, your faucet

Nobody — including the token operator — can retune, drain, or stop a
faucet you deployed from your own wallet. That is not a limitation of
the kit. That is the kit.
