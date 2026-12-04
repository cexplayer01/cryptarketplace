// Cryptarketplace public ledger generator — Besu series (chain 76141).
//
// The PC-chain ledger (gen-ledger.mjs) witnesses the local prototype
// chain. This generator gives the permissioned Besu chain on the VPS the
// SAME standard of public proof, as its own series, so neither history
// contaminates the other:
//
//   ledger-besu.json    -- canonical record for this generation
//   ledger-besu.html    -- the public page, embedding the JSON's SHA-256
//   snapshots-besu/     -- append-only archive of every generation
//
// Same guarantees as the PC series (v3):
//  - generatedAt + head block on every ledger (lag is visible).
//  - Hash-chained snapshots: every generation embeds the SHA-256 of the
//    previous Besu ledger; a rewritten or skipped history breaks it.
//  - Mint/burn reconciliation from Transfer events for BOTH tokens:
//    the plain DUST token and the governed token (DUSTGoverned).
//  - Faucet registry aggregation with sources + registryWarnings.
// Plus what only exists on Besu:
//  - Governed issuance: every executed mint is listed, and deposit-bound
//    executions are linked to the deposit that backed them
//    (DepositMintProposed -> MintExecuted), so anyone can count
//    deposits against mints.
//  - The deposit registry itself: every registered deposit (serial,
//    type, weight, purity, photo hash, counter, consumed?) is listed,
//    read from DepositRegistry.getDeposit — the issuance discipline is
//    the public record, not an operator claim.
//
// Besu differences handled here:
//  - eth_getLogs rejects ranges over 5000 blocks, so log scans are
//    chunked into 4500-block windows.
//  - Event topics are computed with Node's keccak-256 (OpenSSL), with
//    env overrides (TOPIC_DRIP / TOPIC_TRANSFER) if ever needed.
//
// Config (files in LEDGER_BASE):
//   token-address.txt   plain DUST token address
//   faucets.json        [{name, address, dripDust, cooldownSeconds}]
//   registry-sources.json  (optional, same semantics as gen-ledger v3)
//   addresses.json      name -> address (known wallets)
//   governed.json       {governedToken, registry}
//   reserve-manifest.json  (OPTIONAL — the issuer-reserve manifest. A
//      portable format, not a location: any counter keeps their own
//      manifest wherever they like. When a manifest is present locally,
//      the ledger gains a Reserve section (reserve ounces registered
//      on-chain vs the access token's supply, and the coverage per
//      ounce), computed from the chain + that local file — anyone can
//      reproduce it without this project. When NO manifest is present,
//      the ledger is exactly what it was before: no reserve key, no
//      reserve section, no warnings.)
// Env: RPC_URL (default the VM's Besu tunnel http://127.0.0.1:18545),
//      LEDGER_BASE (default ./besu-ledger-base next to this script's cwd),
//      RESERVE_MANIFEST (path override; default LEDGER_BASE/reserve-manifest.json),
//      RESERVE_SERIAL_PREFIX (default "RSV-").
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const RPC = process.env.RPC_URL || 'http://127.0.0.1:18545';
const BASE = process.env.LEDGER_BASE || './besu-ledger-base';
const keccak = (s) => '0x' + createHash('keccak-256').update(s).digest('hex');
const TOPIC_TRANSFER = process.env.TOPIC_TRANSFER || keccak('Transfer(address,address,uint256)');
const TOPIC_DRIP = process.env.TOPIC_DRIP || keccak('Drip(address,uint256)');
const TOPIC_DEP_REG = keccak('DepositRegistered(uint256,string,string,address)');
const TOPIC_DEP_CONSUMED = keccak('DepositConsumed(uint256)');
const TOPIC_DMP = keccak('DepositMintProposed(uint256,uint256,address,uint256)');
const TOPIC_ME = keccak('MintExecuted(uint256,address,uint256)');
const ZERO = '0x0000000000000000000000000000000000000000';
const LOG_WINDOW = 4500;

async function rpc(method, params) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(method + ': ' + JSON.stringify(j.error));
  return j.result;
}

const token = readFileSync(BASE + '/token-address.txt', 'utf8').trim();
const governedCfg = JSON.parse(readFileSync(BASE + '/governed.json', 'utf8'));
const GOV = governedCfg.governedToken;
const REG = governedCfg.registry;

const chainId = parseInt(await rpc('eth_chainId', []), 16);
const headBlock = parseInt(await rpc('eth_blockNumber', []), 16);
const generatedAt = new Date().toISOString();

async function getLogs(filter) {
  const out = [];
  for (let s = 0; s <= headBlock; s += LOG_WINDOW) {
    out.push(...await rpc('eth_getLogs', [{ ...filter, fromBlock: '0x' + s.toString(16), toBlock: '0x' + Math.min(s + LOG_WINDOW - 1, headBlock).toString(16) }]));
  }
  return out;
}
const blockTime = async (n) => parseInt((await rpc('eth_getBlockByNumber', ['0x' + n.toString(16), false])).timestamp, 16);

const sel = (sig) => '0x' + createHash('keccak-256').update(sig).digest('hex').slice(0, 8);
const callTo = (to, data) => rpc('eth_call', [{ to, data }, 'latest']);
const balOf = async (tok, a) => BigInt(await callTo(tok, sel('balanceOf(address)') + a.slice(2).padStart(64, '0')));
const supplyOf = async (tok) => BigInt(await callTo(tok, sel('totalSupply()')));
const supply = await supplyOf(token);
const dust = (wei) => {
  const w = BigInt(wei); const whole = w / 10n ** 18n; const frac = (w % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
};
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// --- Faucet registry aggregation (same semantics as gen-ledger v3) ---------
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
    if (registryByAddr.has(key)) continue;
    registryByAddr.set(key, { ...f, source });
  }
}
mergeRegistry(parseFaucetArray(readFileSync(BASE + '/faucets.json', 'utf8'), 'faucets.json'), { type: 'local', location: 'faucets.json' });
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

// --- Previous Besu ledger: the hash-chain link ------------------------------
let prevLedgerSha256 = null;
let prevHeadBlock = null;
const prevPath = BASE + '/ledger-besu.json';
if (existsSync(prevPath)) {
  const prevBytes = readFileSync(prevPath, 'utf8');
  try {
    const prev = JSON.parse(prevBytes);
    if (prev && prev.token && prev.token.contract === token && prev.chain && prev.chain.id === chainId) {
      prevLedgerSha256 = sha256(prevBytes);
      prevHeadBlock = prev.chain ? prev.chain.headBlock : null;
      const pDir = BASE + '/snapshots-besu';
      mkdirSync(pDir, { recursive: true });
      const pName = `ledger-b${prevHeadBlock}-${prevLedgerSha256.slice(0, 12)}.json`;
      if (!existsSync(pDir + '/' + pName)) writeFileSync(pDir + '/' + pName, prevBytes);
    }
  } catch { /* unparseable previous ledger: genesis link stays null */ }
}

// --- Faucets + drips ---------------------------------------------------------
const faucets = [];
const allDrips = [];
let inFaucets = 0n, givenWei = 0n;
for (const f of registry) {
  const logs = await getLogs({ address: f.address, topics: [TOPIC_DRIP] });
  const drips = [];
  for (const l of logs) {
    const block = parseInt(l.blockNumber, 16);
    drips.push({ faucet: f.name, block, tx: l.transactionHash, to: '0x' + l.topics[1].slice(26), amountWei: BigInt(l.data).toString(), timestamp: await blockTime(block) });
  }
  drips.sort((a, b) => a.block - b.block || a.tx.localeCompare(b.tx));
  const bal = await balOf(token, f.address);
  const given = drips.reduce((s, d) => s + BigInt(d.amountWei), 0n);
  inFaucets += bal; givenWei += given;
  faucets.push({ name: f.name, contract: f.address, dripDust: String(f.dripDust), cooldownSeconds: f.cooldownSeconds, balanceWei: bal.toString(), givenWei: given.toString(), dripCount: drips.length, source: f.source });
  allDrips.push(...drips);
}
allDrips.sort((a, b) => a.block - b.block || a.tx.localeCompare(b.tx));

// --- Mint/burn reconciliation for one token ----------------------------------
async function reconcile(tok) {
  const tlogs = await getLogs({ address: tok, topics: [TOPIC_TRANSFER] });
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
  const reported = await supplyOf(tok);
  const computedSupply = mintedWei - burnedWei;
  return {
    mintedWei, burnedWei, mintCount, burnCount, mints, burns,
    block: {
      mintedWei: mintedWei.toString(), mintCount,
      burnedWei: burnedWei.toString(), burnCount,
      computedSupplyWei: computedSupply.toString(),
      reportedSupplyWei: reported.toString(),
      supplyMatches: computedSupply === reported,
      mints: mints.map(m => ({ ...m, amountDust: dust(m.amountWei) })),
      burns: burns.map(b => ({ ...b, amountDust: dust(b.amountWei) })),
    },
  };
}
const plain = await reconcile(token);
const reconciliation = {
  ...plain.block,
  givenAwayWei: givenWei.toString(),
  dripSumMatches: allDrips.reduce((s, d) => s + BigInt(d.amountWei), 0n) === givenWei,
  faucetBalancesSumWei: inFaucets.toString(),
};

// --- Governed token: executions + deposit linkage -----------------------------
const gov = await reconcile(GOV);
const dmpLogs = await getLogs({ address: GOV, topics: [TOPIC_DMP] });
const proposalDeposit = new Map(); // proposalId -> depositId
for (const l of dmpLogs) proposalDeposit.set(BigInt(l.topics[1]).toString(), BigInt(l.topics[2]).toString());
const meLogs = await getLogs({ address: GOV, topics: [TOPIC_ME] });
const executions = [];
let depositMintedWei = 0n, plainMintedWei = 0n;
for (const l of meLogs) {
  const id = BigInt(l.topics[1]).toString();
  const to = '0x' + l.topics[2].slice(26);
  const amount = BigInt(l.data);
  const depositId = proposalDeposit.has(id) ? proposalDeposit.get(id) : null;
  if (depositId !== null) depositMintedWei += amount; else plainMintedWei += amount;
  executions.push({ proposalId: id, depositId, to, amountWei: amount.toString(), amountDust: dust(amount), block: parseInt(l.blockNumber, 16), tx: l.transactionHash });
}
executions.sort((a, b) => a.block - b.block || a.tx.localeCompare(b.tx));
const governed = {
  contract: GOV,
  registry: REG,
  totalSupplyWei: gov.block.reportedSupplyWei,
  reconciliation: gov.block,
  executions,
  depositMintedWei: depositMintedWei.toString(),
  plainMintedWei: plainMintedWei.toString(),
  // Cross-check: every executed mint is a Transfer from the zero address,
  // so deposit-bound + plain executed amounts must equal governed minted.
  executionsSumMatches: depositMintedWei + plainMintedWei === gov.mintedWei,
};

// --- Deposit registry: the issuance record ------------------------------------
// Minimal ABI decoder for getDeposit(uint256) ->
// (string,string,uint256,uint256,bytes32,string,address,uint256,bool)
function decodeGetDeposit(hex) {
  const buf = Buffer.from(hex.slice(2), 'hex');
  const word = (i) => buf.subarray(i * 32, i * 32 + 32);
  const u256 = (i) => BigInt('0x' + word(i).toString('hex'));
  const strAt = (off) => {
    const len = Number(BigInt('0x' + buf.subarray(off, off + 32).toString('hex')));
    return buf.subarray(off + 32, off + 32 + len).toString('utf8');
  };
  const dyn = (i) => strAt(Number(u256(i)));
  return {
    serial: dyn(0), itemType: dyn(1),
    weightGrams: u256(2).toString(), purityBps: u256(3).toString(),
    photoHash: '0x' + word(4).toString('hex'),
    counterId: dyn(5),
    registeredBy: '0x' + word(6).toString('hex').slice(24),
    registeredAt: u256(7).toString(),
    consumed: u256(8) !== 0n,
  };
}
const depCount = Number(BigInt(await callTo(REG, sel('depositCount()'))));
const regLogs = await getLogs({ address: REG, topics: [TOPIC_DEP_REG] });
const regBlockById = new Map();
for (const l of regLogs) regBlockById.set(BigInt(l.topics[1]).toString(), { block: parseInt(l.blockNumber, 16), tx: l.transactionHash });
const deposits = [];
for (let i = 0; i < depCount; i++) {
  const data = sel('getDeposit(uint256)') + BigInt(i).toString(16).padStart(64, '0');
  const d = decodeGetDeposit(await callTo(REG, data));
  const meta = regBlockById.get(String(i)) || {};
  deposits.push({ id: i, ...d, registeredBlock: meta.block ?? null, registeredTx: meta.tx ?? null });
}
const consumedCount = deposits.filter(d => d.consumed).length;
const depositSection = {
  registry: REG,
  depositCount: depCount,
  consumedCount,
  unconsumedCount: depCount - consumedCount,
  deposits,
  // Linkage: the set of deposits consumed on the registry side must be
  // exactly the set of deposits backing executed mints on the token side.
  linkageMatches: (() => {
    const consumedIds = new Set(deposits.filter(d => d.consumed).map(d => String(d.id)));
    const backedIds = new Set(executions.filter(e => e.depositId !== null).map(e => e.depositId));
    return consumedIds.size === backedIds.size && [...consumedIds].every(x => backedIds.has(x));
  })(),
};

// --- Reserve coverage (only when a reserve manifest is supplied locally) -----
// Computed from the chain (the deposit registry's own record above) plus a
// LOCALLY supplied manifest file. No manifest -> reserve stays null and the
// ledger below is byte-for-byte the pre-reserve behavior.
const reserveManifestPath = process.env.RESERVE_MANIFEST || (BASE + '/reserve-manifest.json');
const RESERVE_PREFIX = process.env.RESERVE_SERIAL_PREFIX || 'RSV-';
let reserve = null;
if (existsSync(reserveManifestPath)) {
  const rm = JSON.parse(readFileSync(reserveManifestPath, 'utf8'));
  const declaredEntries = Array.isArray(rm.entries) ? rm.entries.length : 0;
  const registeredOz = deposits.filter(d => d.serial.startsWith(RESERVE_PREFIX)).length;
  reserve = {
    serialPrefix: RESERVE_PREFIX,
    manifestEntries: declaredEntries,
    reserveOuncesRegistered: registeredOz,
    accessSupplyWei: supply.toString(),
    accessSupplyDust: dust(supply),
    coveragePerOunceDust: registeredOz > 0 ? dust(supply / BigInt(registeredOz)) : null,
  };
}

const holders = {};
for (const [name, a] of Object.entries(addrs)) holders[name] = { address: a, balanceWei: (await balOf(token, a)).toString() };

const ledger = {
  project: 'Cryptarketplace',
  version: 3,
  series: 'besu-76141',
  generatedAt,
  registryWarnings,
  prevLedgerSha256,
  prevHeadBlock,
  token: { name: 'Cryptarketplace', symbol: 'DUST', contract: token, decimals: 18 },
  chain: { id: chainId, kind: 'permissioned Besu chain (VPS, QBFT, zero gas)', headBlock },
  totals: { totalSupplyWei: supply.toString(), inFaucetsWei: inFaucets.toString(), givenAwayWei: givenWei.toString(), dripCount: allDrips.length, faucetCount: faucets.length },
  reconciliation,
  faucets,
  holders,
  drips: allDrips.map(d => ({ ...d, amountDust: dust(d.amountWei) })),
  governed,
  deposits: depositSection,
  ...(reserve ? { reserve } : {}),
};
const json = JSON.stringify(ledger, null, 2) + '\n';
const sha = sha256(json);

const snapDir = BASE + '/snapshots-besu';
mkdirSync(snapDir, { recursive: true });
const snapName = `ledger-b${headBlock}-${sha.slice(0, 12)}.json`;
const snapPath = snapDir + '/' + snapName;
if (!existsSync(snapPath)) writeFileSync(snapPath, json);
writeFileSync(BASE + '/ledger-besu.json', json);

const faucetRows = faucets.map(f => `<tr><td>${f.name}</td><td class="mono">${f.contract}</td><td>${f.dripDust} DUST / ${f.cooldownSeconds}s</td><td>${dust(f.balanceWei)} DUST</td><td>${dust(f.givenWei)} DUST (${f.dripCount})</td></tr>`).join('\n');
const rows = ledger.drips.map(d => `<tr><td>${d.block}</td><td>${d.faucet}</td><td class="mono">${d.to}</td><td>${d.amountDust} DUST</td><td class="mono">${d.tx.slice(0, 18)}…</td></tr>`).join('\n');
const holderRows = Object.entries(holders).map(([n, h]) => `<tr><td>${n}</td><td class="mono">${h.address}</td><td>${dust(h.balanceWei)} DUST</td></tr>`).join('\n');
const execRows = executions.map(e => `<tr><td>${e.proposalId}</td><td>${e.depositId === null ? '— (plain governed mint)' : 'deposit ' + e.depositId}</td><td class="mono">${e.to}</td><td>${e.amountDust} DUST</td><td class="mono">${e.tx.slice(0, 18)}…</td></tr>`).join('\n');
const depRows = deposits.map(d => `<tr><td>${d.id}</td><td>${d.serial}</td><td>${d.itemType}</td><td>${d.weightGrams} g · ${d.purityBps} bps</td><td>${d.counterId}</td><td>${d.consumed ? 'consumed (mint issued)' : 'open'}</td></tr>`).join('\n');
const reserveHtml = reserve ? `<h2>Reserve — issuer backing you can count</h2>
<p>The issuer's own physical reserve, registered on the same deposit registry as any counter's stock and counted here from the chain itself. The reserve manifest behind this section is a portable file any holder can supply locally — this section is computed from the chain plus that file, and anyone can reproduce it.</p>
<table><tr><th>Quantity</th><th>Amount</th><th>Source</th></tr>
<tr><td>Reserve rounds declared in the manifest</td><td>${reserve.manifestEntries}</td><td>The locally supplied reserve manifest</td></tr>
<tr><td>Reserve ounces registered on-chain (${reserve.serialPrefix} series)</td><td>${reserve.reserveOuncesRegistered} oz</td><td>Deposit registry record above</td></tr>
<tr><td>Access token (DUST) total supply</td><td>${reserve.accessSupplyDust} DUST</td><td><code>totalSupply()</code></td></tr>
<tr><td>Coverage — supply per reserve ounce</td><td>${reserve.coveragePerOunceDust === null ? '— (no reserve deposits registered yet)' : reserve.coveragePerOunceDust + ' DUST per oz'}</td><td>Supply ÷ registered reserve ounces</td></tr>
</table>
` : '';
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cryptarketplace — Besu Chain Ledger (76141)</title>
<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;line-height:1.5;color:#111}table{border-collapse:collapse;width:100%;margin:1rem 0}td,th{border:1px solid #ccc;padding:.4rem .5rem;text-align:left;font-size:.9rem}.mono{font-family:ui-monospace,monospace;word-break:break-all}.big{font-size:1.6rem;font-weight:700}.card{border:1px solid #ddd;border-radius:10px;padding:1rem;margin:1rem 0}code{background:#f2f2f2;padding:.1rem .3rem;border-radius:4px}</style></head>
<body>
<h1>Cryptarketplace — Besu Chain Ledger</h1>
<p>The giveaway ledger for the permissioned Besu chain (id 76141) — the network home of the governed token and the deposit registry. It carries the same proof standard as the <a href="/cryptarketplace-ledger.html">prototype-chain ledger</a>: hash-chained snapshots, mint/burn reconciliation, and a generation stamp, so a stale or rewritten history announces itself. On this chain the ledger also witnesses <strong>issuance discipline</strong>: every governed mint is listed, deposit-bound mints name the deposit that backed them, and the deposit registry's own record is published alongside, so anyone can count deposits against mints.</p>
<p><strong>Generated:</strong> ${generatedAt} · <strong>Chain head block:</strong> ${headBlock} · If this page is old, that is visible here.</p>
<div class="card"><div class="big">${dust(givenWei)} DUST given away</div>
<p>${allDrips.length} faucet drips across ${faucets.length} faucets · ${dust(supply)} DUST total supply · ${dust(inFaucets)} DUST held in faucets, available to claim</p></div>
<h2>Reconciliation — supply you can check, not trust (plain DUST)</h2>
<table><tr><th>Quantity</th><th>Amount</th><th>Source</th></tr>
<tr><td>Minted (all time)</td><td>${dust(plain.mintedWei)} DUST (${plain.mintCount} mints)</td><td>Token Transfer events from the zero address</td></tr>
<tr><td>Burned (all time)</td><td>${dust(plain.burnedWei)} DUST (${plain.burnCount} burns)</td><td>Token Transfer events to the zero address</td></tr>
<tr><td>Minted − burned</td><td>${dust(plain.block.computedSupplyWei)} DUST</td><td>Computed from the events above</td></tr>
<tr><td>Total supply reported by the contract</td><td>${dust(supply)} DUST</td><td><code>totalSupply()</code></td></tr>
<tr><td>Supply reconciles</td><td>${plain.block.supplyMatches ? 'YES' : 'NO — do not trust this ledger'}</td><td>Computed vs reported</td></tr>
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
<h2>Governed token — every executed mint</h2>
<p>Governed token (DUSTGoverned): <span class="mono">${GOV}</span> · supply ${dust(gov.block.reportedSupplyWei)} DUST · minted − burned reconciles: ${gov.block.supplyMatches ? 'YES' : 'NO'} · deposit-bound issuance ${dust(depositMintedWei)} DUST · plain governed issuance ${dust(plainMintedWei)} DUST.</p>
<table><tr><th>Proposal</th><th>Backing</th><th>Recipient</th><th>Amount</th><th>Transaction</th></tr>
${execRows || '<tr><td colspan="5">No governed mints yet.</td></tr>'}
</table>
<h2>Deposit registry — the issuance record</h2>
<p>Registry: <span class="mono">${REG}</span> · ${depCount} deposits logged · ${consumedCount} consumed by a mint · registry ↔ mint linkage reconciles: ${depositSection.linkageMatches ? 'YES' : 'NO — do not trust this ledger'}. Deposit photos are never on-chain and never hosted by the project: only each photo's SHA-256 is recorded, counters keep the originals, and any copy anywhere can be proven against the hash.</p>
<table><tr><th>Id</th><th>Serial</th><th>Item</th><th>Weight · purity</th><th>Counter</th><th>Status</th></tr>
${depRows || '<tr><td colspan="6">No deposits yet.</td></tr>'}
</table>
${reserveHtml}<h2>Known wallets</h2>
<table><tr><th>Role</th><th>Address</th><th>Balance</th></tr>
${holderRows}
</table>
<h2>Contracts</h2>
<p>Token (DUST): <span class="mono">${token}</span><br>Chain: permissioned Besu, id ${chainId}, at block ${headBlock}. Source + verifier: <a href="https://github.com/cexplayer01/cryptarketplace">github.com/cexplayer01/cryptarketplace</a>.</p>
<h2>Verify this page</h2>
<p>SHA-256 of <a href="/cryptarketplace-ledger-besu.json"><code>ledger-besu.json</code></a>: <span class="mono">${sha}</span></p>
<p>Download the JSON, hash it with any SHA-256 tool, and compare. <strong>Hash chain:</strong> this ledger embeds the SHA-256 of the previous Besu ledger (<span class="mono">${prevLedgerSha256 || 'none — genesis of the Besu series'}</span>), and every generation is archived byte-exact as a snapshot (<code>${snapName}</code>). Run <code>verify-ledger-besu.mjs</code> from the public repository against a folder holding <code>ledger-besu.json</code> and its <code>snapshots-besu/</code> to walk the whole chain and re-check the arithmetic — including the deposit ↔ mint linkage — with no chain access and no trust in this page required.</p>
</body></html>
`;
writeFileSync(BASE + '/ledger-besu.html', html);
console.log(JSON.stringify({ series: 'besu-76141', version: 3, faucets: faucets.length, drips: allDrips.length, givenDust: dust(givenWei), supplyDust: dust(supply), supplyMatches: plain.block.supplyMatches, governedSupplyDust: dust(gov.block.reportedSupplyWei), governedMatches: gov.block.supplyMatches, executions: executions.length, executionsSumMatches: governed.executionsSumMatches, deposits: depCount, consumed: consumedCount, linkageMatches: depositSection.linkageMatches, reserve: reserve ? { manifestEntries: reserve.manifestEntries, ouncesRegistered: reserve.reserveOuncesRegistered, coveragePerOunceDust: reserve.coveragePerOunceDust } : null, registryWarnings, generatedAt, headBlock, prevLedgerSha256, snapshot: snapName, sha256: sha }));
