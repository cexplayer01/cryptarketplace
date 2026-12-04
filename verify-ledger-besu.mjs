// Cryptarketplace Besu-series ledger verifier — anyone-can-check,
// no chain access. Companion to gen-ledger-besu.mjs.
//
// Usage: node verify-ledger-besu.mjs [LEDGER_DIR]
//   LEDGER_DIR holds ledger-besu.json and snapshots-besu/ (defaults to cwd).
//
// What it proves, from the files alone:
//  1. The current ledger-besu.json is archived byte-exact as a snapshot
//     whose filename carries its SHA-256 prefix.
//  2. The hash chain is intact: following prevLedgerSha256 links reaches
//     a genesis Besu ledger (prev = null); every link resolves to a
//     snapshot whose actual SHA-256 matches the link.
//  3. The reconciliation arithmetic holds in EVERY snapshot:
//     minted - burned == reported total supply, for the plain DUST
//     token AND the governed token; drip rows sum to givenAway; faucet
//     givens/balances sum to their totals; counts match their rows.
//  4. Governed issuance linkage: executed mints split into deposit-bound
//     and plain; their sum equals the governed token's minted total;
//     the set of deposits the registry marks consumed is EXACTLY the
//     set of deposits backing executed deposit-bound mints — one
//     deposit, one mint, checkable from the published files alone.
//  5. Chain heads are non-decreasing along the chain.
//
// What it does NOT prove: that the chain the ledger describes is the
// real one. That check needs a node (regenerate with
// gen-ledger-besu.mjs against your own RPC). This tool makes the
// published history internally tamper-evident; it does not manufacture
// trust in the source chain, and it says so.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const dir = process.argv[2] || '.';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const fail = [];
const ok = [];
const check = (cond, msg) => (cond ? ok : fail).push(msg);

const ledgerPath = dir + '/ledger-besu.json';
if (!existsSync(ledgerPath)) { console.error('FAIL: no ledger-besu.json in ' + dir); process.exit(1); }
const snapDir = dir + '/snapshots-besu';
if (!existsSync(snapDir)) { console.error('FAIL: no snapshots-besu/ in ' + dir); process.exit(1); }

const snapByHash = new Map();
for (const name of readdirSync(snapDir)) {
  if (!name.endsWith('.json')) continue;
  const bytes = readFileSync(snapDir + '/' + name, 'utf8');
  const h = sha256(bytes);
  check(name.includes(h.slice(0, 12)), `snapshot ${name}: filename hash prefix matches its bytes`);
  snapByHash.set(h, { name, bytes, ledger: JSON.parse(bytes) });
}

function checkRecon(r, L, label, prefix) {
  check(!!r, `${label}: ${prefix} reconciliation block present`);
  if (!r) return;
  check(BigInt(r.mintedWei) - BigInt(r.burnedWei) === BigInt(r.computedSupplyWei),
    `${label}: ${prefix} minted - burned == computed supply`);
  check(BigInt(r.computedSupplyWei) === BigInt(r.reportedSupplyWei) && r.supplyMatches === true,
    `${label}: ${prefix} computed supply == reported totalSupply`);
  const mSum = r.mints.reduce((s, m) => s + BigInt(m.amountWei), 0n);
  const bSum = r.burns.reduce((s, b) => s + BigInt(b.amountWei), 0n);
  check(mSum === BigInt(r.mintedWei) && bSum === BigInt(r.burnedWei),
    `${label}: ${prefix} mint/burn rows sum to their totals`);
  check(r.mints.length === r.mintCount && r.burns.length === r.burnCount,
    `${label}: ${prefix} mint/burn counts match rows`);
  void L;
}

function checkArithmetic(L, label) {
  check(L.series === 'besu-76141' && L.chain && L.chain.id === 76141, `${label}: Besu series / chain id 76141`);
  const r = L.reconciliation;
  checkRecon(r, L, label, 'plain');
  if (r) {
    check(BigInt(r.reportedSupplyWei) === BigInt(L.totals.totalSupplyWei),
      `${label}: plain reconciliation supply == totals supply`);
    const dripSum = L.drips.reduce((s, d) => s + BigInt(d.amountWei), 0n);
    check(dripSum === BigInt(L.totals.givenAwayWei), `${label}: drip rows sum to givenAway`);
    check(BigInt(r.givenAwayWei) === BigInt(L.totals.givenAwayWei), `${label}: reconciliation givenAway == totals givenAway`);
    check(L.drips.length === L.totals.dripCount, `${label}: dripCount matches rows`);
    const fGiven = L.faucets.reduce((s, f) => s + BigInt(f.givenWei), 0n);
    check(fGiven === BigInt(L.totals.givenAwayWei), `${label}: faucet givens sum to givenAway`);
    const fBal = L.faucets.reduce((s, f) => s + BigInt(f.balanceWei), 0n);
    check(fBal === BigInt(L.totals.inFaucetsWei), `${label}: faucet balances sum to inFaucets`);
  }
  check(Array.isArray(L.registryWarnings), `${label}: registryWarnings is an array`);
  check(L.faucets.every(f => f.source && f.source.type && f.source.location),
    `${label}: every faucet tagged with its registry source`);

  // Governed token + deposit linkage.
  const g = L.governed, d = L.deposits;
  check(!!g && !!d, `${label}: governed + deposits sections present`);
  if (g && d) {
    checkRecon(g.reconciliation, L, label, 'governed');
    check(BigInt(g.totalSupplyWei) === BigInt(g.reconciliation.reportedSupplyWei),
      `${label}: governed totalSupply == its reconciliation supply`);
    const execSum = g.executions.reduce((s, e) => s + BigInt(e.amountWei), 0n);
    check(execSum === BigInt(g.reconciliation.mintedWei),
      `${label}: executed mints sum to governed minted total`);
    const depSum = g.executions.filter(e => e.depositId !== null).reduce((s, e) => s + BigInt(e.amountWei), 0n);
    const plainSum = g.executions.filter(e => e.depositId === null).reduce((s, e) => s + BigInt(e.amountWei), 0n);
    check(depSum === BigInt(g.depositMintedWei) && plainSum === BigInt(g.plainMintedWei),
      `${label}: deposit-bound + plain execution split matches stated totals`);
    check(g.executionsSumMatches === true, `${label}: executionsSumMatches flag true`);
    check(d.deposits.length === d.depositCount, `${label}: deposit rows match depositCount`);
    const consumedIds = new Set(d.deposits.filter(x => x.consumed).map(x => String(x.id)));
    check(consumedIds.size === d.consumedCount && d.consumedCount + d.unconsumedCount === d.depositCount,
      `${label}: consumed/unconsumed counts match rows`);
    const backedIds = g.executions.filter(e => e.depositId !== null).map(e => e.depositId);
    check(new Set(backedIds).size === backedIds.length, `${label}: no deposit backs two executed mints`);
    check(consumedIds.size === new Set(backedIds).size && [...consumedIds].every(x => new Set(backedIds).has(x)),
      `${label}: consumed deposits == deposits backing executed mints (one deposit, one mint)`);
    check(d.linkageMatches === true, `${label}: linkageMatches flag true`);
    check(d.deposits.every(x => /^0x[0-9a-fA-F]{64}$/.test(x.photoHash)),
      `${label}: every deposit carries a bytes32 photo hash`);
  }
}

const curBytes = readFileSync(ledgerPath, 'utf8');
const curHash = sha256(curBytes);
check(snapByHash.has(curHash), 'current ledger-besu.json is archived byte-exact in snapshots-besu/');
let L = JSON.parse(curBytes);
let depth = 0, prevBlock = Infinity;
while (L) {
  const label = `besu-ledger@${L.chain ? L.chain.headBlock : '?'} (${(L.generatedAt || 'no-time')})`;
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
check(L === null, `hash chain terminates at a genesis Besu ledger (depth ${depth})`);

console.log(`Snapshots on disk: ${snapByHash.size}; chain depth: ${depth}`);
for (const m of ok) console.log('  ok  ' + m);
for (const m of fail) console.log('FAIL  ' + m);
console.log(fail.length ? `\nRESULT: FAIL (${fail.length} checks)` : `\nRESULT: PASS (${ok.length} checks)`);
process.exit(fail.length ? 1 : 0);
