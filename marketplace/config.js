// Cryptarketplace counter app — deployment config (chain 76141, Besu on the VPS).
// HARDENED deployment (Workstream C, 2026-12-04): registry + governed token
// re-pointed to the hardened contracts. Pre-hardening config backed up at
// /data/backups-bah/2026-12-04-hardening/config.js.pre-hardening on the box.
// rpcUrl here points at the VM-side end of the SSH tunnel documented in
// infra/BESU.md (ssh -L 18545:127.0.0.1:8545). The Besu RPC itself is
// bound to the box's localhost only and is never exposed publicly; a
// browser that should use this app must run where the tunnel lands.
// (Started from the LIVE box config fetched 2026-12-11; the fetch redacted
// the token line, so `token` below is the hardened DUSTGoverned address
// cross-checked against ~/workspace/cryptarketplace/STATE.md.)
//
// Accounts/bidding/downloads additions (2026-12-11):
// - logServiceUrl: base URL of a cm-logd mirror (see build/service/). The
//   service is a replaceable mirror, never a trusted party: every record is
//   signed in the browser and hash-chained, and any mirror can serve the
//   same log. Point this at any mirror; the app verifies what it reads.
// - anchorContract: PLACEHOLDER — address of the tiny Anchor.sol contract
//   once the deploy workstream deploys it on Besu 76141. Until then the
//   app displays the log head hash so it can be compared by hand.
// - logMirrorUrls: read-only failover copies of the same log (R1-F4). The
//   app reads the primary first and falls back to these, showing which
//   source it used; writes always go to logServiceUrl only.
// - anchorSender: the cm-logd anchor account on Besu. The app's anchor
//   check (R1-F3) counts only Anchored events whose transaction sender is
//   this account (per R3-1 — the event itself is permissionless).
window.CM_CONFIG = {
  rpcUrl: "http://127.0.0.1:18545",
  registry: "0x70e0bA845a1A0F2DA3359C97E0285013525FFC49",
  token: "0x99bbA657f2BbC93c02D617f8bA121cB8Fc104Acf",
  logServiceUrl: "https://boundedagentharness.com/cryptarketplace-log",
  logMirrorUrls: ["https://raw.githubusercontent.com/cexplayer01/cryptarketplace/cm-data/log/log.jsonl"],
  anchorContract: "0xb7278A61aa25c888815aFC32Ad3cC52fF24fE575", // Anchor.sol deployed on Besu 76141, 2026-12-11 (deploy tx 0xc823eb374e5bf26a9c8c330460867c6c064fea878d4a8b627429ab30d1c4fac9)
  anchorSender: "0x462D6D345f5f0b0F0de228Dfc1876A7de56f40Ef" // cm-logd anchor account (deploy record, FINAL-DEPLOY-NOTES §2b)
};
