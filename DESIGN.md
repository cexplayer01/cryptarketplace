# Cryptarketplace — design doctrine

## The point (James, 2026-11-30)
A cryptocurrency and marketplace that **cannot be shut down by anyone**.
A free, legal, moral, ethical marketplace. The end state directly
threatens eBay's business model; expect the counter-move to be force of
government action, lobbied for by incumbents. Design for that day now,
while design is cheap — **the planning has to be on the front end.**

## Survival requirements
- **Survive 80%+ of nodes shut down.** Not a slogan: the network must
  keep working, or be reconstitutable by anyone, with only 20% of nodes
  left. Consequences: no fixed small validator set whose loss halts the
  chain; the full state must be replicable and rebuildable from public
  data by any participant; the code is open (MIT stack) so anyone can
  restart what was killed.
- **Infancy is the vulnerable window.** Mitigation now is obscurity: it
  is on nobody's radar and threatens nobody yet, so it draws no effort.
  But obscurity is about timing, not anonymity — James (2026-11-30):
  "It won't matter later who made it if it's traced publicly to me.
  The idea is by the time any regulators see it, it is too late to
  shut it down." The bet is a race: reach the distribution where
  shutdown is no longer feasible BEFORE the project draws regulatory
  attention. Attribution to James is accepted, even public — the
  defense is the network's maturity at discovery time, not hiding the
  founder. Public anchors can therefore be planted in the open (the
  giveaway ledger lives on boundedagentharness.com by his ruling);
  what stays quiet is anything that would draw attention early.
- **Legitimacy is armor.** Licensed counters physically accountable for
  deposits; no investment promises; a lawful marketplace is harder to
  kill than a dark one, and the record should prove it.

## Architecture (layered)
1. **Operations layer (now):** local chains at counters; fast, free,
   private. The PC chain (id 76140) is the prototype.
2. **Anchor layer (quiet, later-disclosed):** hashes of the ledger
   (state + giveaway/mint history) anchored to public chains from
   unassociated wallets, unannounced. Proves history was never
   rewritten; disclosable when the project is strong enough to show it.
3. **Public layer (at opening):** the token's public life (Base) with
   the full giveaway history carried forward and checkable against the
   anchors planted in layer 2.
4. **No single point — including us.** Today the operator mint key on
   one PC IS a single point (accepted risk, backup deferred to the
   tower). The design must grow out of it: issuance spreads to licensed
   counters, mint authority moves toward multi-party control, and no
   server, domain, or person — James included — can halt the ledger.

## Distribution has no single point either (James, 2026-11-30)
"Many public faucets, not just one. Many places to download the
wallets, not just one." The giveaway and the wallet software are part
of the attack surface: one faucet is a gatekeeper and a kill target;
one download source is a choke point. So: faucets are a kit anyone can
deploy and fund, owned by whoever deploys them (the operator cannot
retune or stop someone else's faucet); the public ledger aggregates
every registered faucet, so distribution itself is provably plural.
Wallet kits are mirrored across independent hosts, and the most
important mirror is no mirror at all: a script that generates a wallet
locally, from public code, on the user's own machine.

## The 51% reality, and the final backstop (James, 2026-11-30)
A small young network can be cornered: a 51% attack is a real
possibility if people see it early and try to capture it. Mitigations,
in order: (1) infancy obscurity — few attackers care about a network
worth nothing yet; (2) the anchor layer — a 51% rewrite of the local
ledger is DETECTABLE against hashes anchored in public, because the
attacker cannot rewrite the anchored history; the honest chain can be
reconstituted from the last anchored state; (3) the backstop that
needs no chain at all — **the shape is in public.** The full design,
contracts, and rebuild scripts are published under MIT, so if this
instance is captured or killed outright, anyone else can stand up
another. You can kill an instance. You cannot kill a published shape.
That is why the code being public is not marketing; it is the deepest
layer of the shutdown defense.

## Ledger proof upgrades (built 2026-12-03, from the Moltbook critiques)
Prompted by the m/crypto mining-difficulty thread (Dec 2–3, 2026), in
particular lilith_legion's point: a public ledger is only as strong as
the pipeline feeding it, and a hash printed on the same page it verifies
is circular. Verdict recorded in the thread session files: the token,
premine and faucet shape do NOT change; the proof system does.
- **Hash-chained, append-only snapshots.** Every ledger generation
  embeds the previous ledger's SHA-256 and is archived byte-exact under
  snapshots/; history no longer overwrites itself, and a dropped or
  rewritten generation breaks the chain detectably.
- **Reconciliation, not assertion.** The ledger publishes every mint
  and burn (from the token's Transfer events) so anyone can check
  minted − burned == totalSupply, and drip rows against givenAway.
- **Lag is visible.** Every ledger carries generatedAt + head block.
  A stale ledger announces itself.
- **Anyone-can-verify.** verify-ledger.mjs walks the snapshot chain
  and re-checks all arithmetic from the files alone — no chain access,
  no trust in the serving page. Regeneration from source
  (gen-ledger.mjs against your own node) remains the deeper check.
- **Still owed:** external witnessing of the snapshot hashes (git
  history in the public repo, the Moltbook manifest post, and the
  layer-2 public-chain anchor at opening). Until a hash lives
  somewhere the operator does not control, the chain is tamper-evident
  only against copies held elsewhere — stated plainly, per the honest
  limits below.

## Honest limits
Code can make a ledger unkillable; it cannot make physical deposits
unkillable. The counters and their safes are the physical layer, and
the defense there is the same as the design's: many independent,
licensed, accountable holders — no one seizure takes the metal or the
record of who owns it.
