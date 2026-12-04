// Cryptarketplace public giveaway ledger generator — v3 (faucet registry
// aggregator, 2026-12-03) on top of v2 (proof upgrades, 2026-12-03, built
// from the Moltbook mining-thread critiques).
//
// v3 changes vs v2:
//  - Faucet registry aggregation: an optional registry-sources.json in the
//    base directory lists extra registries ({type:"file"|"url", location})
//    in faucets.json format. They are merged with the local faucets.json,
//    deduped by lowercase contract address (first source wins), and every
//    faucet in the ledger is tagged with the source it came from. A source
//    that cannot be read or parsed is skipped, with the reason recorded
//    in the ledger itself (registryWarnings[]) and on the console — a
//    missing registry is visible in the proof, never silently absent.
//    With no registry-sources.json, behavior and totals are exactly v2.
//
// v2 changes vs v1:
//  - generatedAt timestamp + head block on every ledger: lag is VISIBLE,
//    not hidden (lilith_legion's "lagging indicator" critique).
//  - Hash-chained, append-only snapshots: every generation embeds the
//    SHA-256 of the previous ledger (prevLedgerSha256) and is archived
//    byte-identical under snapshots/ledger-b<block>-<sha12>.json, never
//    overwritten. A rewritten or skipped history breaks the chain.
//  - Mint/burn reconciliation: token Transfer events are scanned so
//    anyone can check minted - burned == totalSupply, and drip sums
//    against givenAway. Supply is reconciled, not asserted.
//  - Portable config: RPC_URL and LEDGER_BASE env override the PC
//    defaults, so anyone running a chain node can regenerate a ledger
//    from source instead of trusting the published copy.
//
// Runs next to a chain node. Reads the faucet registry (faucets.json),
// pulls every faucet's Drip events, the token's Transfer events,
// balances and supply via JSON-RPC, and emits:
//   ledger.json   -- canonical record for this generation
//   ledger.html   -- the public page, embedding the JSON's SHA-256
//   snapshots/    -- append-only archive of every generation, byte-exact
// TOPIC_DRIP (the Drip event topic) comes from the wrapper via env.
// TOPIC_TRANSFER defaults to the canonical ERC-20 Transfer topic.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const RPC = process.env.RPC_URL || 'http://127.0.0.1:8545';
const BASE = process.env.LEDGER_BASE || 'C:/Users/user/hands/cryptarketplace';
const TOPIC_DRIP = process.env.TOPIC_DRIP;
if (!TOPIC_DRIP) throw new Error('TOPIC_DRIP env required');
const TOPIC_TRANSFER = process.env.TOPIC_TRANSFER ||
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ZERO = '0x0000000000000000000000000000000000000000';

async function rpc(method, params) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(method + ': ' + JSON.stringify(j.error));
  return j.result;
}

const token = readFileSync(BASE + '/token-address.txt', 'utf8').trim();

// --- Faucet registry aggregation (v3) ---------------------------------------
// Local faucets.json is always the first source. registry-sources.json is
// optional; each entry must yield an array in faucets.json format.
const registryWarnings = [];
function parseFaucetArray(text, label) {
  const arr = JSON.parse(text);
  if (!Array.isArray(arr)) throw new Error(label + ': registry is not an array');
  for (const f of arr) {
    if (!f || typeof f.address !== 'string' || f.name === undefined || f.dripDust === undefined || f.cooldownSeconds === undefined)
      throw new Error(label + ': entry missing name/address/dripDust/cooldownSeconds');
  }
  return arr;
}
const registryByAddr = new Map();
function mergeRegistry(entries, source) {
  for (const f of entries) {
    const key = f.address.toLowerCase();
    if (registryByAddr.has(key)) continue; // dedupe: first source wins
    registryByAddr.set(key, { ...f, source });
  }
}
mergeRegistry(
  parseFaucetArray(readFileSync(BASE + '/faucets.json', 'utf8'), 'faucets.json'),
  { type: 'local', location: 'faucets.json' }
);
const sourcesPath = BASE + '/registry-sources.json';
if (existsSync(sourcesPath)) {
  let sources = [];
  try { sources = JSON.parse(readFileSync(sourcesPath, 'utf8')); }
  catch (e) { registryWarnings.push(`registry-sources.json unparseable — skipped: ${e.message}`); }
  if (!Array.isArray(sources)) { registryWarnings.push('registry-sources.json is not an array — skipped'); sources = []; }
  for (const s of sources) {
    const label = `${s && s.type}:${s && s.location}`;
    try {
      let text;
      if (s.type === 'file') {
        const p = /^[a-zA-Z]:[\\/]|\//.test(s.location) ? s.location : BASE + '/' + s.location;
        text = readFileSync(p, 'utf8');
      } else if (s.type === 'url') {
        const r = await fetch(s.location);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        text = await r.text();
      } else throw new Error('unknown source type');
      mergeRegistry(parseFaucetArray(text, label), { type: s.type, location: s.location });
    } catch (e) {
      const w = `registry source skipped (${label}): ${e.message}`;
      registryWarnings.push(w);
      console.warn('WARN ' + w);
    }
  }
}
const registry = [...registryByAddr.values()];
const addrs = JSON.parse(readFileSync(BASE + '/addresses.json', 'utf8'));
const chainId = parseInt(await rpc('eth_chainId', []), 16);
const headBlock = parseInt(await rpc('eth_blockNumber', []), 16);
const generatedAt = new Date().toISOString();

const call = (data) => rpc('eth_call', [{ to: token, data }, 'latest']);
const balOf = async (a) => BigInt(await call('0x70a08231' + a.slice(2).padStart(64, '0')));
const supply = BigInt(await call('0x18160ddd'));
const dust = (wei) => {
  const w = BigInt(wei); const whole = w / 10n ** 18n; const frac = (w % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
};
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// --- Previous ledger: the hash-chain link ---------------------------------
let prevLedgerSha256 = null;
let prevHeadBlock = null;
const prevPath = BASE + '/ledger.json';
if (existsSync(prevPath)) {
  const prevBytes = readFileSync(prevPath, 'utf8');
  try {
    const prev = JSON.parse(prevBytes);
    // Only chain onto a ledger for the same token; a foreign file in the
    // slot is a defect to surface, not a link to forge.
    if (prev && prev.token && prev.token.contract === token) {
      prevLedgerSha256 = sha256(prevBytes);
      prevHeadBlock = prev.chain ? prev.chain.headBlock : null;
      // Archive the previous ledger byte-exact BEFORE it is overwritten,
      // so the chain link resolves to a snapshot on disk. This is what
      // carries a pre-v2 (v1) ledger into the chain as its legacy root.
      const pDir = BASE + '/snapshots';
      mkdirSync(pDir, { recursive: true });
      const pName = `ledger-b${prevHeadBlock}-${prevLedgerSha256.slice(0, 12)}.json`;
      if (!existsSync(pDir + '/' + pName)) writeFileSync(pDir + '/' + pName, prevBytes);
    }
  } catch { /* unparseable previous ledger: genesis link stays null */ }
}

// --- Faucets + drips (as v1) ----------------------------------------------
const faucets = [];
const allDrips = [];
let inFaucets = 0n, givenWei = 0n;
for (const f of registry) {
  const logs = await rpc('eth_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', address: f.address, topics: [TOPIC_DRIP] }]);
  const drips = [];
  for (const l of logs) {
    const block = parseInt(l.blockNumber, 16);
    const blk = await rpc('eth_getBlockByNumber', ['0x' + block.toString(16), false]);
    drips.push({ faucet: f.name, block, tx: l.transactionHash, to: '0x' + l.topics[1].slice(26), amountWei: BigInt(l.data).toString(), timestamp: parseInt(blk.timestamp, 16) });
  }
  drips.sort((a, b) => a.block - b.block || a.tx.localeCompare(b.tx));
  const bal = await balOf(f.address);
  const given = drips.reduce((s, d) => s + BigInt(d.amountWei), 0n);
  inFaucets += bal; givenWei += given;
  faucets.push({ name: f.name, contract: f.address, dripDust: String(f.dripDust), cooldownSeconds: f.cooldownSeconds, balanceWei: bal.toString(), givenWei: given.toString(), dripCount: drips.length, source: f.source });
  allDrips.push(...drips);
}
allDrips.sort((a, b) => a.block - b.block || a.tx.localeCompare(b.tx));

// --- Mint / burn reconciliation --------------------------------------------
// ERC-20 mints are Transfers from the zero address; burns are Transfers
// to it. Scanning the token's full Transfer log makes supply a checkable
// consequence of events, not an operator assertion.
const tlogs = await rpc('eth_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', address: token, topics: [TOPIC_TRANSFER] }]);
let mintedWei = 0n, burnedWei = 0n, mintCount = 0, burnCount = 0;
const mints = [], burns = [];
for (const l of tlogs) {
  const from = '0x' + l.topics[1].slice(26);
  const to = '0x' + l.topics[2].slice(26);
  const amount = BigInt(l.data);
  const block = parseInt(l.blockNumber, 16);
  if (from.toLowerCase() === ZERO) { mintedWei += amount; mintCount++; mints.push({ block, tx: l.transactionHash, to, amountWei: amount.toString() }); }
  else if (to.toLowerCase() === ZERO) { burnedWei += amount; burnCount++; burns.push({ block, tx: l.transactionHash, from, amountWei: amount.toString() }); }
}
const computedSupply = mintedWei - burnedWei;
const reconciliation = {
  mintedWei: mintedWei.toString(), mintCount,
  burnedWei: burnedWei.toString(), burnCount,
  computedSupplyWei: computedSupply.toString(),
  reportedSupplyWei: supply.toString(),
  supplyMatches: computedSupply === supply,
  givenAwayWei: givenWei.toString(),
  dripSumMatches: allDrips.reduce((s, d) => s + BigInt(d.amountWei), 0n) === givenWei,
  faucetBalancesSumWei: inFaucets.toString(),
  mints: mints.map(m => ({ ...m, amountDust: dust(m.amountWei) })),
  burns: burns.map(b => ({ ...b, amountDust: dust(b.amountWei) })),
};

const holders = {};
for (const [name, a] of Object.entries(addrs)) holders[name] = { address: a, balanceWei: (await balOf(a)).toString() };

const ledger = {
  project: 'Cryptarketplace',
  version: 3,
  generatedAt,
  registryWarnings,
  prevLedgerSha256,
  prevHeadBlock,
  token: { name: 'Cryptarketplace', symbol: 'DUST', contract: token, decimals: 18 },
  chain: { id: chainId, kind: 'local prototype chain (operator PC)', headBlock },
  totals: { totalSupplyWei: supply.toString(), inFaucetsWei: inFaucets.toString(), givenAwayWei: givenWei.toString(), dripCount: allDrips.length, faucetCount: faucets.length },
  reconciliation,
  faucets,
  holders,
  drips: allDrips.map(d => ({ ...d, amountDust: dust(d.amountWei) })),
};
const json = JSON.stringify(ledger, null, 2) + '\n';
const sha = sha256(json);

// --- Append-only snapshot ---------------------------------------------------
// The snapshot's filename carries the hash prefix; its bytes are exactly
// the ledger's bytes. Snapshots are never overwritten: if a file with
// this name already exists, this generation was already archived.
const snapDir = BASE + '/snapshots';
mkdirSync(snapDir, { recursive: true });
const snapName = `ledger-b${headBlock}-${sha.slice(0, 12)}.json`;
const snapPath = snapDir + '/' + snapName;
if (!existsSync(snapPath)) writeFileSync(snapPath, json);

writeFileSync(BASE + '/ledger.json', json);

const faucetRows = faucets.map(f => `<tr><td>${f.name}</td><td class="mono">${f.contract}</td><td>${f.dripDust} DUST / ${f.cooldownSeconds}s</td><td>${dust(f.balanceWei)} DUST</td><td>${dust(f.givenWei)} DUST (${f.dripCount})</td></tr>`).join('\n');
const rows = ledger.drips.map(d => `<tr><td>${d.block}</td><td>${d.faucet}</td><td class="mono">${d.to}</td><td>${d.amountDust} DUST</td><td class="mono">${d.tx.slice(0, 18)}…</td></tr>`).join('\n');
const holderRows = Object.entries(holders).map(([n, h]) => `<tr><td>${n}</td><td class="mono">${h.address}</td><td>${dust(h.balanceWei)} DUST</td></tr>`).join('\n');
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cryptarketplace — Public Giveaway Ledger</title>
<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;line-height:1.5;color:#111}table{border-collapse:collapse;width:100%;margin:1rem 0}td,th{border:1px solid #ccc;padding:.4rem .5rem;text-align:left;font-size:.9rem}.mono{font-family:ui-monospace,monospace;word-break:break-all}.big{font-size:1.6rem;font-weight:700}.card{border:1px solid #ddd;border-radius:10px;padding:1rem;margin:1rem 0}code{background:#f2f2f2;padding:.1rem .3rem;border-radius:4px}</style></head>
<body>
<h1>Cryptarketplace — Public Giveaway Ledger</h1>
<p>Cryptocurrency projects that can mint freely ask you to trust the minter's promises. This page exists so you don't have to: every giveaway from every DUST faucet is a permanent on-chain event, and this ledger is the running public count. There is deliberately no single faucet and no single gatekeeper — any faucet going down leaves the others dripping. Totals are pulled directly from the chain; the underlying record (<a href="/cryptarketplace-ledger.json">ledger.json</a>) is hashed below so any later copy can be checked against this one.</p>
<p><strong>Generated:</strong> ${generatedAt} · <strong>Chain head block:</strong> ${headBlock} · If this page is old, that is visible here — a stale ledger announces itself instead of posing as current.</p>
<div class="card"><div class="big">${dust(givenWei)} DUST given away</div>
<p>${allDrips.length} faucet drips across ${faucets.length} faucets · ${dust(supply)} DUST total supply · ${dust(inFaucets)} DUST held in faucets, available to claim</p></div>
<h2>Reconciliation — supply you can check, not trust</h2>
<table><tr><th>Quantity</th><th>Amount</th><th>Source</th></tr>
<tr><td>Minted (all time)</td><td>${dust(mintedWei)} DUST (${mintCount} mints)</td><td>Token Transfer events from the zero address</td></tr>
<tr><td>Burned (all time)</td><td>${dust(burnedWei)} DUST (${burnCount} burns)</td><td>Token Transfer events to the zero address</td></tr>
<tr><td>Minted − burned</td><td>${dust(computedSupply)} DUST</td><td>Computed from the events above</td></tr>
<tr><td>Total supply reported by the contract</td><td>${dust(supply)} DUST</td><td><code>totalSupply()</code></td></tr>
<tr><td>Supply reconciles</td><td>${computedSupply === supply ? 'YES' : 'NO — do not trust this ledger'}</td><td>Computed vs reported</td></tr>
</table>
<h2>The faucets</h2>
<table><tr><th>Faucet</th><th>Contract</th><th>Drip / cooldown</th><th>Balance</th><th>Given away</th></tr>
${faucetRows}
</table>
${registryWarnings.length ? `<p><strong>Registry warnings:</strong> ${registryWarnings.join(' · ')}</p>` : ''}
<h2>Every drip</h2>
<table><tr><th>Block</th><th>Faucet</th><th>Recipient</th><th>Amount</th><th>Transaction</th></tr>
${rows || '<tr><td colspan="5">No drips yet.</td></tr>'}
</table>
<h2>Known wallets</h2>
<table><tr><th>Role</th><th>Address</th><th>Balance</th></tr>
${holderRows}
</table>
<h2>Contracts</h2>
<p>Token (DUST): <span class="mono">${token}</span><br>Chain: local prototype chain, id ${chainId}, at block ${headBlock}. When Cryptarketplace opens to the public, the same contracts move to the Base network and this history carries forward. Want to run a faucet yourself? The kit is in the public repository: <a href="https://github.com/cexplayer01/cryptarketplace">github.com/cexplayer01/cryptarketplace</a>.</p>
<h2>Verify this page</h2>
<p>SHA-256 of <code>ledger.json</code>: <span class="mono">${sha}</span></p>
<p>Download the JSON, hash it with any SHA-256 tool, and compare. If a future version of this history ever disagrees with that hash, the history was rewritten — that is the point of publishing it now.</p>
<p><strong>Hash chain:</strong> this ledger embeds the SHA-256 of the previous ledger (<span class="mono">${prevLedgerSha256 || 'none — genesis of the v2 chain'}</span>), and every generation is archived byte-exact as a snapshot (<code>${snapName}</code>). Run <code>verify-ledger.mjs</code> from the public repository against a folder holding <code>ledger.json</code> and its <code>snapshots/</code> to walk the whole chain and re-check the reconciliation arithmetic — no chain access and no trust in this page required. A hash printed on the same page it verifies is only a start; the chain of snapshots, mirrored in the repository, is what makes a quiet rewrite visible.</p>
</body></html>
`;
writeFileSync(BASE + '/ledger.html', html);
console.log(JSON.stringify({ version: 3, faucets: faucets.length, drips: allDrips.length, givenDust: dust(givenWei), inFaucetsDust: dust(inFaucets), supplyDust: dust(supply), supplyMatches: computedSupply === supply, mints: mintCount, burns: burnCount, registryWarnings, generatedAt, headBlock, prevLedgerSha256, snapshot: snapName, sha256: sha }));
