# BUILD-INFO — production bundle (served copy)

Generated 2026-12-12 by `build/tools/bundle-hash.mjs` run against the
SERVED directory on the production host
(`/data/muse-sites/bah/cryptarketplace-app/`), after production copy #3
of the accounts/bidding/downloads train (the WS9 ad match + R1 fixes
F3/F4/F7 + fix 2 train). The same values are served publicly at
`https://boundedagentharness.com/cryptarketplace-app/build-info.json`
(public by design) and shown in the app footer.

| Field | Value |
|---|---|
| indexHtmlSha256 | `c78b12fc475c6185241566ff1620aa0e9aa3ddafaf809ed03fc66efd58aaf381` |
| appJsSha256 | `800694ac340dec982b07cf954d7c5879eeb763bc589335c43b8385414a7e6f7a` |
| builtAt | `2026-12-13T04:33:05.140Z` |

Vendored file hashes are in the served `build-info.json` and in
`marketplace/VENDORED.md`.

## Besu anchor of this bundle

- Contract: `0xb7278A61aa25c888815aFC32Ad3cC52fF24fE575` (Anchor.sol, Besu chain 76141)
- Call: `anchor(bytes32 indexHtmlSha256, uint256 seq)` with seq = 40
  (the cm-logd record count at anchor time)
- Tx: `0x574cae63a80b67b67e505c71a3360edc85b1377f4cc1bd420cbe3bc26fae784d`
  — status success, block 338148, Anchored event emitted.
