# BUILD-INFO — production bundle (served copy)

Generated 2026-12-12 by `build/tools/bundle-hash.mjs` run against the
SERVED directory on the production host
(`/data/muse-sites/bah/cryptarketplace-app/`), after production copy #4
of the accounts/bidding/downloads train (the R2 cold-start review fix
round: feedback notice, settlement-method guard, party-gated settlement
controls, download waiting state, search empty state, logged-out CTA,
wordmark fit, counter framing). The same values are served publicly at
`https://boundedagentharness.com/cryptarketplace-app/build-info.json`
(public by design) and shown in the app footer.

| Field | Value |
|---|---|
| indexHtmlSha256 | `7803d4604f4ee742e59b8f95cdffb262e5146801a93369c962d976c0329e78d1` |
| appJsSha256 | `b3218044e22b07069cc5b68dffcde831281f120b75c2412dacd191f7b78aa742` |
| builtAt | `2026-12-13T05:02:23.277Z` |

Vendored file hashes are in the served `build-info.json` and in
`marketplace/VENDORED.md`.

## Besu anchor of this bundle

- Contract: `0xb7278A61aa25c888815aFC32Ad3cC52fF24fE575` (Anchor.sol, Besu chain 76141)
- Call: `anchor(bytes32 indexHtmlSha256, uint256 seq)` with seq = 110
  (the cm-logd record count at anchor time)
- Tx: `0x8e6fbbe14cc02b9d826df8bac3a6cd77a4a144338d6cc4e2c45b6163966181cf`
  — status success, block 339026, Anchored event emitted.

## Prior bundle (production copy #3, same train)

- indexHtmlSha256 `c78b12fc475c6185241566ff1620aa0e9aa3ddafaf809ed03fc66efd58aaf381`,
  appJsSha256 `800694ac340dec982b07cf954d7c5879eeb763bc589335c43b8385414a7e6f7a`,
  anchor tx `0x574cae63a80b67b67e505c71a3360edc85b1377f4cc1bd420cbe3bc26fae784d`
  (block 338148, seq 40).
