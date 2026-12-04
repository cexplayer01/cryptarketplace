# COUNTERS — the counter handbook

A counter is a licensed, physically accountable shop in the
Cryptarketplace network. Counters take physical deposits, register them
on-chain, hand out DUST claim tickets, take the tickets back when items
sell, and burn them when items are redeemed. This page is the counter's
operating sheet — especially for the one part that is deliberately
*not* like a normal marketplace: the photos.

## Deposits in one paragraph

When an item comes over the counter, you register it in the
DepositRegistry: serial, item type, weight, purity, the SHA-256 hash of
its photo, and your counter id. That record is what a governed mint is
issued against — one deposit backs exactly one mint, and the registry
marks the deposit consumed when the mint executes. A second mint
against the same deposit cannot execute. The deposit record is public
and permanent; count on it being checked, because it will be — the
published ledgers list every deposit next to every mint.

## Photos: the hash is the address (James's ruling, 2026-12-04)

**Deposit photos are never uploaded to the project. There is no photo
server, no upload endpoint, and no central archive — on purpose.** A
single host for every deposit photo would be a single place to shut
down, subpoena, or lose, and this network is built so that no such
place exists. Instead:

- **You keep the original.** The counter that took the deposit keeps
  the photo, the same way it keeps the item. It is your record, in your
  custody, under your normal backup habits.
- **Only the hash goes on-chain.** At registration you record the
  photo's SHA-256 (`photoHash`). The hash is the photo's address and
  its proof in one: it names exactly one possible file, byte for byte.
- **Mirrors are optional and plural.** Anyone — another counter, a
  customer, a witness running an archive — *may* keep a copy of any
  deposit photo. No mirror is official, no mirror is required, and no
  mirror is trusted: a copy is believed only after it is checked
  against the hash (below).
- **Any copy can be proven.** Whoever holds a file that claims to be a
  deposit photo can settle the question in one step:

  ```sh
  node tools/verify-photo.mjs <photo-file> <deposit-id>
  # -> MATCH (exit 0) or NO MATCH (exit 1)
  ```

  The tool reads the deposit's `photoHash` from the registry and
  compares it to the file's SHA-256. Byte-identical file: MATCH.
  Re-encoded, resized, cropped, edited, or substituted file: NO MATCH —
  only the exact bytes the counter hashed at deposit time match.
- **Losing copies loses nothing.** If every mirror of a photo vanished,
  the on-chain hash still binds the deposit: whoever produces the
  photo later — above all the counter who took it — can prove it is
  *the* photo. And if the photo is gone for good, the deposit record
  (serial, weight, purity, counter, timestamps) still stands; the
  network never needed the picture itself, only its fingerprint.

Practical notes:

- Hash the photo **as taken**, before any app re-encodes it. The
  counter app hashes the file you pick, in the browser, at
  registration — that is the moment the fingerprint is fixed. If you
  later export or recompress the photo, keep the original file too:
  the export will not match, the original will.
- Keep the original with the item's paperwork, named by serial. When
  an item is redeemed or disputed, the photo you produce is checked
  against the hash in seconds.
- Never send deposit photos to the project operator "for safekeeping."
  That rebuilds the central host this design refuses to have. If you
  want redundancy, mirror with another counter you trust — plural,
  independent, and each copy provable.

## Selling and redeeming

- **Sale in situ:** the item stays on your shelf; the buyer pays and
  the deposit's DUST moves from seller to buyer. Supply does not
  change. The physical item and its claim ticket change owners
  together — never one without the other.
- **Redemption:** the holder surrenders the DUST and takes the item;
  the DUST is burned. Supply falls by the redeemed amount, and the
  ledger's mint/burn reconciliation shows it.
- **Signals:** tiny DUST transfers (even 1 wei) are the network's
  information layer — markers, acknowledgements, proofs of life. They
  cost nothing on the counter chains and are how counters talk without
  a central server.

## What you never do

- Never register a deposit for an item you have not physically taken
  in. The registry is the network's root of trust; a phantom deposit
  is the one fraud this design cannot hash its way out of — it can
  only expose it, publicly, against your counter id.
- Never mint against a deposit twice, lend your counter wallet, or
  register under another counter's id.
- Never treat any single website, ledger page, or mirror — including
  the project's own — as the authority. The chain is the record; the
  ledgers are witnesses; the hashes are the proof.
