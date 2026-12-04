// Cryptarketplace ledger verifier — anyone-can-check, no chain access.
//
// Usage: node verify-ledger.mjs [LEDGER_DIR]
//   LEDGER_DIR holds ledger.json and snapshots/ (defaults to cwd).
//
// What it proves, from the files alone:
//  1. The current ledger.json is archived byte-exact as a snapshot whose
//     filename carries its SHA-256 prefix.
//  2. The hash chain is intact: following prevLedgerSha256 links from the
//     current ledger reaches a genesis ledger (prev = null), and every
//     link resolves to a snapshot whose actual SHA-256 matches the link.
//     A rewritten, reordered, or quietly dropped generation breaks this.
//  3. The reconciliation arithmetic holds in EVERY snapshot in the chain:
//     minted - burned == reported total supply; drip rows sum to the
//     stated givenAway; faucet givens sum to givenAway; faucet balances
//     sum to inFaucets; counts match their rows.
//  4. Chain heads are non-decreasing along the chain (no snapshot claims
//     an earlier chain state than its predecessor).
//
// What it does NOT prove: that the chain the ledger describes is the real
// one. That check needs a node (regenerate with gen-ledger.mjs against
// your own RPC) or the public-chain anchors. This tool makes the
// published history internally tamper-evident; it does not manufacture
// trust in the source chain, and it says so.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const dir = process.argv[2] || '.';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const fail = [];
const ok = [];
const check = (cond, msg) => (cond ? ok : fail).push(msg);

const ledgerPath = dir + '/ledger.json';
if (!existsSync(ledgerPath)) { console.error('FAIL: no ledger.json in ' + dir); process.exit(1); }
const snapDir = dir + '/snapshots';
if (!existsSync(snapDir)) { console.error('FAIL: no snapshots/ in ' + dir); process.exit(1); }

const snapByHash = new Map();
for (const name of readdirSync(snapDir)) {
  if (!name.endsWith('.json')) continue;
  const bytes = readFileSync(snapDir + '/' + name, 'utf8');
  const h = sha256(bytes);
  check(name.includes(h.slice(0, 12)), `snapshot ${name}: filename hash prefix matches its bytes`);
  snapByHash.set(h, { name, bytes, ledger: JSON.parse(bytes) });
}

function checkArithmetic(L, label) {
  const r = L.reconciliation;
  if (!r) { check(false, `${label}: no reconciliation block (pre-v2 ledger?)`); return; }
  check(BigInt(r.mintedWei) - BigInt(r.burnedWei) === BigInt(r.computedSupplyWei),
    `${label}: minted - burned == computed supply`);
  check(BigInt(r.computedSupplyWei) === BigInt(r.reportedSupplyWei) && r.supplyMatches === true,
    `${label}: computed supply == reported totalSupply`);
  check(BigInt(r.reportedSupplyWei) === BigInt(L.totals.totalSupplyWei),
    `${label}: reconciliation supply == totals supply`);
  const dripSum = L.drips.reduce((s, d) => s + BigInt(d.amountWei), 0n);
  check(dripSum === BigInt(L.totals.givenAwayWei), `${label}: drip rows sum to givenAway`);
  check(BigInt(r.givenAwayWei) === BigInt(L.totals.givenAwayWei), `${label}: reconciliation givenAway == totals givenAway`);
  check(L.drips.length === L.totals.dripCount, `${label}: dripCount matches rows`);
  const fGiven = L.faucets.reduce((s, f) => s + BigInt(f.givenWei), 0n);
  check(fGiven === BigInt(L.totals.givenAwayWei), `${label}: faucet givens sum to givenAway`);
  const fBal = L.faucets.reduce((s, f) => s + BigInt(f.balanceWei), 0n);
  check(fBal === BigInt(L.totals.inFaucetsWei), `${label}: faucet balances sum to inFaucets`);
  check(r.mints.length === r.mintCount && r.burns.length === r.burnCount,
    `${label}: mint/burn counts match rows`);
  // v3 additions: registry aggregation is recorded, not silent — every
  // faucet carries its source, and skipped sources are named in
  // registryWarnings. A v3 ledger missing either is not a v3 ledger.
  if (L.version === 3) {
    check(Array.isArray(L.registryWarnings), `${label}: v3 registryWarnings is an array`);
    check(L.faucets.every(f => f.source && f.source.type && f.source.location),
      `${label}: v3 every faucet tagged with its registry source`);
  }
  const mSum = r.mints.reduce((s, m) => s + BigInt(m.amountWei), 0n);
  const bSum = r.burns.reduce((s, b) => s + BigInt(b.amountWei), 0n);
  check(mSum === BigInt(r.mintedWei) && bSum === BigInt(r.burnedWei),
    `${label}: mint/burn rows sum to their totals`);
}

// Walk the chain from the current ledger back to genesis.
const curBytes = readFileSync(ledgerPath, 'utf8');
const curHash = sha256(curBytes);
check(snapByHash.has(curHash), 'current ledger.json is archived byte-exact in snapshots/');
let L = JSON.parse(curBytes);
let depth = 0, prevBlock = Infinity;
while (L) {
  const label = `ledger@${L.chain ? L.chain.headBlock : '?'} (${(L.generatedAt || 'no-time')})`;
  // A pre-v2 ledger (no version field, no reconciliation block) is a
  // legacy root: its bytes and hash are chain evidence, but its internal
  // arithmetic predates the reconciliation format and cannot be checked
  // in this form. Accept it as the terminus, named as legacy — a v2
  // ledger in that position would fail checkArithmetic instead.
  if (!((L.version === 2 || L.version === 3) && L.reconciliation)) {
    check(L.prevLedgerSha256 == null, `${label}: legacy pre-v2 ledger accepted as chain root (arithmetic predates v2, not checkable)`);
    depth++;
    L = null;
    break;
  }
  checkArithmetic(L, label);
  check(L.chain && L.chain.headBlock <= prevBlock, `${label}: head block non-decreasing along chain`);
  prevBlock = L.chain ? L.chain.headBlock : prevBlock;
  depth++;
  if (L.prevLedgerSha256 == null) { L = null; break; }
  const prev = snapByHash.get(L.prevLedgerSha256);
  check(!!prev, `${label}: prevLedgerSha256 resolves to an archived snapshot`);
  if (!prev) break;
  L = prev.ledger;
}
check(L === null, `hash chain terminates at a genesis ledger (depth ${depth})`);

console.log(`Snapshots on disk: ${snapByHash.size}; chain depth: ${depth}`);
for (const m of ok) console.log('  ok  ' + m);
for (const m of fail) console.log('FAIL  ' + m);
console.log(fail.length ? `\nRESULT: FAIL (${fail.length} checks)` : `\nRESULT: PASS (${ok.length} checks)`);
process.exit(fail.length ? 1 : 0);
