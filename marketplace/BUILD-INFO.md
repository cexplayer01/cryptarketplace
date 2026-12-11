# BUILD-INFO — production bundle (served copy)

Generated 2026-12-11 by `build/tools/bundle-hash.mjs` run against the
SERVED directory on the production host
(`/data/muse-sites/bah/cryptarketplace-app/`), after the final app copy
of the accounts/bidding/downloads train (production copy #2). The same
values are served publicly at
`https://boundedagentharness.com/cryptarketplace-app/build-info.json`
(public by design) and shown in the app footer.

| Field | Value |
|---|---|
| indexHtmlSha256 | `81a799a9e44a72c609cf2b60ec17e03ff82d5d9412500578abffd11359d4fed7` |
| appJsSha256 | `ba3f7f6b2de1e615eece51e01e93a85d240857bc246015cfda4d8cdddbd839ab` |
| builtAt | `2026-12-11T09:59:56.780Z` |

Vendored file hashes are in the served `build-info.json` and in
`marketplace/VENDORED.md`.

## Besu anchor of this bundle

- Contract: `0xb7278A61aa25c888815aFC32Ad3cC52fF24fE575` (Anchor.sol, Besu chain 76141)
- Call: `anchor(bytes32 indexHtmlSha256, uint256 seq)` with seq = 1
  (the cm-logd record count at anchor time)
- Tx: `0x18ce1e1c6adfac9b7982fea66b8d624fdd684541f3a9c7d9e73ff2e586338289`
  — status success, block 307990, Anchored event emitted.
