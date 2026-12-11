# VENDORED.md — third-party files served same-origin with the app

Threat memo #1 (2026-12-11): the app previously loaded its crypto libraries
from jsDelivr at runtime — a CDN compromise would own every derived key.
All libraries are now vendored under `vendor/`, served same-origin only,
and the page's CSP is `script-src 'self'`. There are **no** CDN references
left in `index.html`, `app.js` or `config.js`.

Each file below was fetched from the exact URL the page used before (the
jsDelivr build that was tested), on 2026-12-11. "As-downloaded SHA-256" is
the hash of the bytes jsDelivr served; "served SHA-256" is the hash of the
file in this directory (identical unless a noted rewrite was required).

| File | Source URL | Version | As-downloaded SHA-256 | Served SHA-256 |
|---|---|---|---|---|
| `vendor/ethers.umd.min.js` | https://cdn.jsdelivr.net/npm/ethers@6.13.4/dist/ethers.umd.min.js | ethers 6.13.4 (UMD) | `fd66c04651929c6a37806a37e8217e6b6aac07c7e816ad478f52690b7429bc61` | `fd66c04651929c6a37806a37e8217e6b6aac07c7e816ad478f52690b7429bc61` |
| `vendor/noble-ed25519.esm.js` | https://cdn.jsdelivr.net/npm/@noble/ed25519@2.3.0/+esm | @noble/ed25519 2.3.0 (ESM bundle) | `0abb4f654059fbb3de0537704b04341176eeb7193690af92be13e13e1a251bce` | `0abb4f654059fbb3de0537704b04341176eeb7193690af92be13e13e1a251bce` |
| `vendor/noble-sha256.esm.js` | https://cdn.jsdelivr.net/npm/@noble/hashes@1.8.0/sha256/+esm | @noble/hashes 1.8.0 (ESM bundle) | `d72769a7350e4b3532d6ea46f578c0efe6021ccc99f5d1c672eaeef42a757e99` | `1f44eabde70214c9ab3df658424bc84d386702a64431566b761681c45d60bfea` † |
| `vendor/noble-sha512.esm.js` | https://cdn.jsdelivr.net/npm/@noble/hashes@1.8.0/sha512/+esm | @noble/hashes 1.8.0 (ESM bundle) | `ec466ebf4f04182ff48cc4062a33f2b3780b408360cabc3d2e559232bf505ca2` | `9575aee9b6f04f1dfee8195e8aed1e071114c8569f10398fe937a5de98e18b43` † |
| `vendor/noble-scrypt.esm.js` | https://cdn.jsdelivr.net/npm/@noble/hashes@1.8.0/scrypt/+esm | @noble/hashes 1.8.0 (ESM bundle) | `690a1b39f27c6cf21aa58034545fa919321d26a1c8e7da9f55120b8a68469ddf` | `c491e370c09b64ae5305ae483d42db7e01f7aa21de212b1616790801e48f445f` † |
| `vendor/noble-crypto.esm.js` | https://cdn.jsdelivr.net/npm/@noble/hashes@1.8.0/crypto/+esm | @noble/hashes 1.8.0 (ESM bundle) | `bfc88405d539223361e23630cbf0b38e26a44dc34cf499e7afe5655a5e2486c5` | `bfc88405d539223361e23630cbf0b38e26a44dc34cf499e7afe5655a5e2486c5` |
| `vendor/common-passwords-10k.txt` | https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/Common-Credentials/10k-most-common.txt | SecLists 10k-most-common (10,000 entries, fetched 2026-12-11) | `68782d6a4a19a4768d5f15dd66bd534e7a33055cc755411e33f16d18c50fdcce` | `68782d6a4a19a4768d5f15dd66bd534e7a33055cc755411e33f16d18c50fdcce` |

† **One-line rewrite, the only change made to any vendored byte stream:**
the jsDelivr bundles for sha256/sha512/scrypt open with an absolute-path
side-effect import, `import"/npm/@noble/hashes@1.8.0/crypto/+esm";`, which
cannot resolve same-origin. It was rewritten to the relative sibling
`import"./noble-crypto.esm.js";` — that sibling is the vendored copy of
exactly that `/crypto/+esm` bundle (row above, bytes unchanged). No other
byte of any library was altered.

Upgrade rule (memo #1): library upgrades are deliberate, reviewed events —
download the new build, diff against the vendored copy, update this file.
The deploy step also runs `build/tools/bundle-hash.mjs`, which writes
`build-info.json` (index/app/vendored hashes) next to the served app; the
app footer displays the index hash and links the repo copy of this file.
