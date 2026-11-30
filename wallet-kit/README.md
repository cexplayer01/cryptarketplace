# Get a DUST wallet

A wallet is how you hold, receive, and send DUST. There is deliberately
no single place to get one — pick any route below. They all produce the
same thing: an address (public, share it to receive) and a private key
(secret, never share it — anyone with the key owns the wallet).

## Route 1 — Make your own, no downloads from anyone (recommended)

With Foundry installed (`https://getfoundry.sh`), run the script in this
folder for your system:

- Windows: `make-wallet.ps1`
- Mac/Linux: `make-wallet.sh`

It creates a brand-new wallet on your own machine and saves the private
key to a file only you control. Nothing is sent anywhere. Back the key
file up like cash: if you lose it, the wallet is gone; if someone else
gets it, the wallet is theirs.

## Route 2 — Any standard Ethereum wallet app

DUST is a standard ERC-20 token, so mainstream wallet apps work. Add the
network from `network.txt` in this folder, then add the token contract
address from the same file. Use only wallet software you obtained from
its maker's official site or your phone's app store — and know that
"many places to download the wallet" is the design: if one source ever
disappears, the others remain, and Route 1 always works.

## Route 3 — A counter does it with you

At any licensed Cryptarketplace counter, staff can generate a wallet
with you in person and hand you the key on paper. The counter never
keeps a copy.

## Network settings (prototype stage)

See `network.txt`. The chain is local while the marketplace is in its
infancy; the same wallet and keys will work when the public network
opens — your address and key do not change.
