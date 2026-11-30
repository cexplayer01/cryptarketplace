# Cryptarketplace

A cryptocurrency and marketplace designed so that **no one can shut it down**.

DUST is a claim-ticket token for a marketplace of licensed, physically
accountable counters: tokens are issued against logged physical deposits,
change hands when the underlying item is sold in situ (the item never
ships), and are burned on redemption. Micro-transfers ("dust") double as
an information system — signals, markers, and proofs that cost nothing to
send on a local chain.

Growth follows the DOGE playbook minus the silliness: abundance, and a
faucet that gives the float away, so the token ends up in everybody's
hands instead of a hoard. Distribution is provable, not promised — every
faucet drip is a permanent on-chain event, and the running giveaway
ledger is published so anyone can count what was actually given away.

The shutdown defense is layered (see DESIGN.md): local counter chains,
public anchors that make ledger rewrites detectable, a public chain at
opening — and this repository. If every running instance were captured
or killed, anyone could rebuild the whole thing from what is published
here. You can kill an instance. You cannot kill a published shape.

## Status

Working prototype: token + faucet deployed and proven on a local chain
(deposit → issue, in-situ transfer, 1-wei signal dust, redeem → burn;
faucet claims with an on-chain cooldown). Public opening is a later
stage by design.

## Rebuild it yourself

```sh
forge install OpenZeppelin/openzeppelin-contracts   # MIT
forge build
anvil --port 8545 --chain-id 76140                  # your own local chain
CM_OWNER=<your address> forge script script/Deploy.s.sol \
  --rpc-url http://127.0.0.1:8545 --broadcast --private-key <your key>
bash demo.sh                                        # the full loop, proven
```

## License

MIT. The code being public is not marketing; it is the deepest layer of
the shutdown defense.
