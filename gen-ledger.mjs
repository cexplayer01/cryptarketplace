// Cryptarketplace public giveaway ledger generator (multi-faucet).
// Runs on the PC next to the local chain. Reads the faucet registry
// (faucets.json), pulls every faucet's Drip events, balances and the
// token supply via JSON-RPC, and emits:
//   ledger.json -- canonical record (stable ordering) anyone can re-hash
//   ledger.html -- the public page, embedding the JSON's SHA-256
// TOPIC_DRIP (the Drip event topic) comes from the wrapper via env.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const RPC = 'http://127.0.0.1:8545';
const BASE = 'C:/Users/user/hands/cryptarketplace';
const TOPIC_DRIP = process.env.TOPIC_DRIP;
if (!TOPIC_DRIP) throw new Error('TOPIC_DRIP env required');

async function rpc(method, params) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(method + ': ' + JSON.stringify(j.error));
  return j.result;
}

const token = readFileSync(BASE + '/token-address.txt', 'utf8').trim();
const registry = JSON.parse(readFileSync(BASE + '/faucets.json', 'utf8'));
const addrs = JSON.parse(readFileSync(BASE + '/addresses.json', 'utf8'));
const chainId = parseInt(await rpc('eth_chainId', []), 16);
const headBlock = parseInt(await rpc('eth_blockNumber', []), 16);

const call = (data) => rpc('eth_call', [{ to: token, data }, 'latest']);
const balOf = async (a) => BigInt(await call('0x70a08231' + a.slice(2).padStart(64, '0')));
const supply = BigInt(await call('0x18160ddd'));
const dust = (wei) => {
  const w = BigInt(wei); const whole = w / 10n ** 18n; const frac = (w % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
};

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
  faucets.push({ name: f.name, contract: f.address, dripDust: String(f.dripDust), cooldownSeconds: f.cooldownSeconds, balanceWei: bal.toString(), givenWei: given.toString(), dripCount: drips.length });
  allDrips.push(...drips);
}
allDrips.sort((a, b) => a.block - b.block || a.tx.localeCompare(b.tx));

const holders = {};
for (const [name, a] of Object.entries(addrs)) holders[name] = { address: a, balanceWei: (await balOf(a)).toString() };

const ledger = {
  project: 'Cryptarketplace',
  token: { name: 'Cryptarketplace', symbol: 'DUST', contract: token, decimals: 18 },
  chain: { id: chainId, kind: 'local prototype chain (operator PC)', headBlock },
  totals: { totalSupplyWei: supply.toString(), inFaucetsWei: inFaucets.toString(), givenAwayWei: givenWei.toString(), dripCount: allDrips.length, faucetCount: faucets.length },
  faucets,
  holders,
  drips: allDrips.map(d => ({ ...d, amountDust: dust(d.amountWei) })),
};
const json = JSON.stringify(ledger, null, 2) + '\n';
const sha = createHash('sha256').update(json).digest('hex');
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
<div class="card"><div class="big">${dust(givenWei)} DUST given away</div>
<p>${allDrips.length} faucet drips across ${faucets.length} faucets · ${dust(supply)} DUST total supply · ${dust(inFaucets)} DUST held in faucets, available to claim</p></div>
<h2>The faucets</h2>
<table><tr><th>Faucet</th><th>Contract</th><th>Drip / cooldown</th><th>Balance</th><th>Given away</th></tr>
${faucetRows}
</table>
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
</body></html>
`;
writeFileSync(BASE + '/ledger.html', html);
console.log(JSON.stringify({ faucets: faucets.length, drips: allDrips.length, givenDust: dust(givenWei), inFaucetsDust: dust(inFaucets), supplyDust: dust(supply), sha256: sha }));
