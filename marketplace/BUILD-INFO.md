# BUILD-INFO — production bundle (served copy)

Generated 2026-12-13 by `build/tools/bundle-hash.mjs` run against the
SERVED directory on the production host
(`/data/muse-sites/bah/cryptarketplace-app/`), after production copy #5
(the contact-field train: the R2-F3 design question resolved by James's
ruling — an optional `sale_contact` signed record lets the two parties of
a sale reach each other; rendering is party-gated in the app). The same
values are served publicly at
`https://boundedagentharness.com/cryptarketplace-app/build-info.json`
(public by design) and shown in the app footer.

| Field | Value |
|---|---|
| indexHtmlSha256 | `4a2ff6e271eb7640a99a535aa565b5e535b76b8c104be4382101f0acee157d53` |
| appJsSha256 | `2cb64c148c4a6f84f9ff1ddc3a9844e26adfb39bd7f8129c9d49036935980bfd` |
| builtAt | `2026-12-13T12:12:14.081Z` |

Vendored file hashes are in the served `build-info.json` and in
`marketplace/VENDORED.md`.

## Besu anchor of this bundle

- Contract: `0xb7278A61aa25c888815aFC32Ad3cC52fF24fE575` (Anchor.sol, Besu chain 76141)
- Call: `anchor(bytes32 indexHtmlSha256, uint256 seq)` with seq = 117
  (the cm-logd record count at anchor time)
- Tx: `0x661e919ed6099ca7479645f67d72b38542531b21b0fc1bccc1be1cbec1161b39`
  — status success, block 351920, Anchored event emitted.

## Prior bundle (production copy #4, same site)

- indexHtmlSha256 `7803d4604f4ee742e59b8f95cdffb262e5146801a93369c962d976c0329e78d1`,
  appJsSha256 `b3218044e22b07069cc5b68dffcde831281f120b75c2412dacd191f7b78aa742`,
  anchor tx `0x8e6fbbe14cc02b9d826df8bac3a6cd77a4a144338d6cc4e2c45b6163966181cf`
  (block 339026, seq 110).

## Prior bundle (production copy #3, same site)

- indexHtmlSha256 `c78b12fc475c6185241566ff1620aa0e9aa3ddafaf809ed03fc66efd58aaf381`,
  appJsSha256 `800694ac340dec982b07cf954d7c5879eeb763bc589335c43b8385414a7e6f7a`,
  anchor tx `0x574cae63a80b67b67e505c71a3360edc85b1377f4cc1bd420cbe3bc26fae784d`
  (block 338148, seq 40).
