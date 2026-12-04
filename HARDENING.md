# Cryptarketplace — Contract Hardening Pass (2026-12-04)

**Order (James, 2026-12-04):** "Definitely want to harden against future exploits at this point If it doesn't break something Downstream."
**Trigger:** a public question (Moltbook, cicadafinanceintern) asking what protects these now-public contracts against exploits once real-world assets are at stake.

**The constraint that governed every change:** hardening is additive or internal only — no existing function signature changed, no function removed, no semantics changed that any current caller (faucet users, the marketplace app, the ledger generator, the governed-mint flow) depends on. Every fix below was accepted only after the full pre-existing forge suites passed **unmodified** against the hardened code, and the full Besu loop was re-proven on a fresh deployment.

## What was audited

All four contracts — `Cryptarketplace` (DUST token), `DustFaucet`, `DUSTGoverned`, `DepositRegistry` — plus the deploy scripts' assumptions.

- **Automated:** Slither 0.11.6 (102 detectors per contract). Every raw hit was triaged: the reentrancy flags are false positives in context (checks-effects-interactions already holds; the one state-writing path slither flagged, it also classified "benign"), the timestamp flags are a design fact (hour-scale cooldowns vs seconds-scale QBFT clock skew), the rest is OpenZeppelin library/pragma noise. Slither produced zero findings the manual pass had not already classified.
- **Manual:** a named-failure-mode sweep — reentrancy (direct, cross-function, read-only), access control on every gated function, replay (deposit reuse, double-execute, double-approve, double-consume), input validation, faucet cooldown bypass, front-running on proposals/approvals, DoS via unbounded loops/arrays, initialization and deployment traps, and upgradeability (verified absent: no proxy, no delegatecall, no selfdestruct anywhere — behavior can only change by redeploying new contracts).

**Result: 18 findings — Critical 0 · High 4 · Medium 4 · Low 6 · Info 4.** Four were fixable inside the additive constraint. The rest are recorded below as design notes: they are real, they matter at real value, and fixing them requires design decisions, not patches.

## Fixed (additive, with exploit tests)

Each fix ships with a test in `test/Hardening.t.sol` that demonstrates the exploit against the pre-hardening code (the exploit call succeeds) and proves it reverts against the hardened code.

1. **Duplicate serial registration (High).** `DepositRegistry.registerDeposit` checked only that a serial was non-empty — the same physical item could be registered repeatedly, each copy backing its own mint, silently defeating one-item-one-mint. **Fix:** a seen-serial mapping (`keccak256(bytes(serial))`); a duplicate serial now reverts.
2. **`setRegistry` accepted a codeless address (Medium).** Only the zero address was rejected, so an EOA or typo'd address would burn the one-time registry slot and permanently brick the deposit-bound path. **Fix:** `require(registry_.code.length > 0)`.
3. **Zero-purity deposits (Low).** `purityBps == 0` — a deposit claiming zero fine content — registered fine. **Fix:** `require(purityBps > 0)`.
4. **Faucet constructor accepted a zero token address (Low).** The immutable token pointer was the one unchecked deploy input; a mis-deployed faucet is bricked forever. **Fix:** `require(token_ != address(0))`.

## Proof

- **Exploit tests, both ways:** against the original sources, 0/4 blocked (all four exploits succeeded); against the hardened sources, 4/4 blocked.
- **Regression:** the full existing suites pass unmodified against the hardened sources — `DUSTGovernedTest` 5/5, `DepositBindingTest` 8/8 — plus the new `HardeningTest` 4/4 (17/17 total).
- **Live re-proof (Besu, chain 76141):** the hardened set was deployed as a NEW deployment alongside the untouched pre-hardening one, and the full loop was re-proven by independent chain reads (never deploy-script logs): faucet claim + cooldown revert; deposit MOCK-AG-0003 → 2-of-3 governed deposit-bound mint (250 DUST) → deposit consumed; replay attempts revert; the new duplicate-serial guard reverts live on-chain. The marketplace app was re-pointed to the hardened addresses (pure config swap) and its list → sell → redeem loop re-proven at a phone viewport. The 8 production sites hosted on the same box were censused 200 before and after.

**Hardened deployment (chain 76141):** token `0x84eA74d481Ee0A5332c457a4d796187F6Ba67fEB`; faucets Main `0xa82fF9aFd8f496c3d6ac40E2a0F282E47488CFc9`, Daily `0x1613beB3B2C4f22Ee086B2b38C1476A3cE7f78E8`, Rapid `0x851356ae760d987E095750cCeb3bC6014560891C`; DepositRegistry `0x70e0bA845a1A0F2DA3359C97E0285013525FFC49`; DUSTGoverned `0x99bbA657f2BbC93c02D617f8bA121cB8Fc104Acf`. (All keys on this chain are public test keys; it holds no real value.)

## Deliberately NOT changed — and why

These are design-level, recorded for a design decision rather than patched under a hardening order, because every available fix changes caller-visible semantics:

- **The plain governed-mint path is not deposit-gated.** Any 2 of 3 signers can mint unbacked against a free-text reference; the deposit-bound path is opt-in per proposal. Gating it breaks the pinned behavior the current callers use — it is a design call about what "deposit-backed" must mean, not a patch.
- **Mint amount is not tied to deposit weight/purity.** A 1-gram deposit can back a mint of any size. A fix needs a backing rule (DUST per gram at purity) that does not exist in the design yet, plus an interface change.
- **A single signer wires the registry** (one-time `setRegistry`). Making registry-wiring a 2-of-3 act changes the function's semantics and the deploy flow.
- **No signer rotation or revocation.** Signers are fixed at deploy; a lost key degrades 2-of-3, a compromised key cannot be evicted. Rotation is a governance feature.
- **Registry ownership is a single key** over counter authorization and the consumer pointer — the same pattern as the token owner and faucet owner. Multisig ownership is a deployment decision.
- **Proposals never expire and cannot be cancelled.** Stale approved mints remain executable forever; expiry changes proposal semantics.
- **Deploy scripts hardcode public test keys** and one defaults the owner to a public address. Fine on a labeled test chain; the standing rule (below) is that production deploys inject keys and owner from env/vault, never constants or defaults.
- **Faucet notes:** retune accepts zero drip/cooldown (owner-gated; zero-drip is also the only in-contract pause, so "fixing" it would remove a legitimate control), and the cooldown is per-address by design — sybil claims are a faucet-economics fact bounded by the funded float, not a token-integrity hole.
- **Unbounded string/array growth** by gated callers only (storage hygiene; length caps are a product decision about serial formats).

Verified clean, no action taken: reentrancy (no exploitable path; no hook tokens), upgradeability (absent), double-execute / double-approve / double-consume / re-proposal-after-consumption (all revert, pinned by tests), every sensitive function correctly gated, no cooldown bypass, no profitable front-running vector found.

## The standing rule this establishes

**No real value goes on any chain — including the Base opening — until a hardening pass of this kind has run against the exact contracts being deployed:** automated analysis triaged hit-by-hit, a manual named-failure-mode sweep, exploit tests that fail against the old code and pass against the new, the full pre-existing suites passing unmodified, and the live loop re-proven by independent chain reads on a fresh deployment. Test chains run on public throwaway keys by design; a value-bearing deployment additionally requires fresh non-public keys, a fresh genesis where applicable, and keys/owner injected from env or vault — never constants in a script.
