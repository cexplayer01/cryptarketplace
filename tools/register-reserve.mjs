// register-reserve — batch-register reserve deposits from a manifest.
//
// James's design constraints (2026-12-04):
//  - The manifest is a PORTABLE FORMAT, not a location. Any counter keeps
//    their own manifest wherever they like; this script reads a manifest
//    from ANY local path given as its argument. No repo, site, or host is
//    required for it to work — only a chain RPC endpoint.
//  - Photos are never hosted centrally: only each photo's SHA-256 goes
//    on-chain. The manifest's photoHome field is a custody record, and it
//    is never sent anywhere by this script.
//
// Usage:
//   node tools/register-reserve.mjs <manifest.json> [options]
// Options:
//   --execute          actually send the registrations (default: dry-run,
//                      prints exactly what it would send, sends nothing)
//   --rpc <url>        JSON-RPC endpoint (default: env RPC_URL, else
//                      http://127.0.0.1:18545 — the VM's Besu tunnel)
//   --registry <addr>  DepositRegistry (default: env REGISTRY, else the
//                      manifest's chain.registry, else the hardened Besu
//                      registry on chain 76141)
//   --expect <n>       expected entry count (default 20 — the reserve
//                      program's size; override for other manifests)
//   --counter-key-env  env var holding the counter private key for
//                      --execute (default CM_COUNTER_KEY). The key is
//                      never embedded in this script or the manifest.
//
// Validation (hard failures — a broken manifest registers NOTHING):
//   exactly --expect entries; unique registryIds; every non-empty
//   photoSha256 is a well-formed 32-byte hex; purityBps in 1..10000;
//   weightGrams > 0. Entries with an empty photoSha256 are NOT READY:
//   they are reported and skipped, never registered.
// Idempotency: registryIds already on-chain are checked (depositCount +
//   getDeposit serials) before anything is sent and skipped — the
//   registry's duplicate-serial guard (hardening A-03) reverts otherwise.
// Weight: the registry contract stores WHOLE grams (every registration to
//   date used 31 for a 1 oz round). The manifest's weightGrams may carry
//   the spec value 31.1035; the on-chain value sent is
//   round(weightGrams), printed in the dry-run so nothing is silent.
// Sending uses `cast send` (Foundry) with --gas-price 0 and
//   --priority-gas-price 0, required on the zero-gas Besu chain (item-8
//   lesson: forge/cast default fees silently stall unfunded senders).
// Exit codes: 0 = ok (dry-run complete, or all ready entries registered /
//   already present), 1 = validation failure, 2 = error.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = { execute: false, expect: 20, keyEnv: 'CM_COUNTER_KEY' };
const positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--execute') opt.execute = true;
  else if (args[i] === '--rpc') opt.rpc = args[++i];
  else if (args[i] === '--registry') opt.registry = args[++i];
  else if (args[i] === '--expect') opt.expect = Number(args[++i]);
  else if (args[i] === '--counter-key-env') opt.keyEnv = args[++i];
  else positional.push(args[i]);
}
const manifestPath = positional[0];
if (!manifestPath) {
  console.error('usage: node tools/register-reserve.mjs <manifest.json> [--execute] [--rpc URL] [--registry ADDR] [--expect N]');
  process.exit(2);
}

let manifest;
try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); }
catch (e) { console.error('ERROR: cannot read/parse manifest: ' + e.message); process.exit(2); }
const entries = manifest.entries;
if (!Array.isArray(entries)) { console.error('VALIDATION FAIL: manifest.entries is not an array'); process.exit(1); }

// --- Validation -------------------------------------------------------------
const problems = [];
if (entries.length !== opt.expect) problems.push(`expected ${opt.expect} entries, found ${entries.length}`);
const seen = new Set();
const HEX64 = /^(0x)?[0-9a-fA-F]{64}$/;
for (const e of entries) {
  const id = e && e.registryId;
  if (!id || typeof id !== 'string') { problems.push('entry missing registryId'); continue; }
  if (seen.has(id)) problems.push(`duplicate registryId: ${id}`);
  seen.add(id);
  if (e.photoSha256 && !HEX64.test(e.photoSha256)) problems.push(`${id}: photoSha256 is not a well-formed 32-byte hex`);
  if (!(Number(e.purityBps) > 0) || Number(e.purityBps) > 10000) problems.push(`${id}: purityBps must be in 1..10000 (got ${e.purityBps})`);
  if (!(Number(e.weightGrams) > 0)) problems.push(`${id}: weightGrams must be > 0 (got ${e.weightGrams})`);
}
if (problems.length) {
  console.error('VALIDATION FAIL — nothing registered:');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(`Manifest valid: ${entries.length} entries, unique registryIds, hashes well-formed where present.`);

const ready = entries.filter(e => e.photoSha256 && HEX64.test(e.photoSha256));
const notReady = entries.filter(e => !(e.photoSha256 && HEX64.test(e.photoSha256)));
for (const e of notReady) console.log(`NOT-READY ${e.registryId}: no photoSha256 yet (status: ${e.status || 'unset'}) — skipped, never registered.`);
if (!ready.length) {
  console.log(`0 of ${entries.length} entries are ready. Nothing to ${opt.execute ? 'send' : 'dry-run'}.`);
  process.exit(0);
}

// --- Chain reads: what is already registered (idempotency) ------------------
const RPC = opt.rpc || process.env.RPC_URL || 'http://127.0.0.1:18545';
const REGISTRY = opt.registry || process.env.REGISTRY || (manifest.chain && manifest.chain.registry) || '0x70e0bA845a1A0F2DA3359C97E0285013525FFC49';
const COUNTER_ID = manifest.counterId || 'counter-van-daele';
async function rpc(method, params) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(method + ': ' + JSON.stringify(j.error));
  return j.result;
}
const sel = (sig) => '0x' + createHash('keccak-256').update(sig).digest('hex').slice(0, 8);
function decodeSerial(hex) {
  const buf = Buffer.from(hex.slice(2), 'hex');
  const off = Number(BigInt('0x' + buf.subarray(0, 32).toString('hex')));
  const len = Number(BigInt('0x' + buf.subarray(off, off + 32).toString('hex')));
  return buf.subarray(off + 32, off + 32 + len).toString('utf8');
}
let onChain = new Set();
try {
  const count = Number(BigInt(await rpc('eth_call', [{ to: REGISTRY, data: sel('depositCount()') }, 'latest'])));
  for (let i = 0; i < count; i++) {
    const data = sel('getDeposit(uint256)') + BigInt(i).toString(16).padStart(64, '0');
    onChain.add(decodeSerial(await rpc('eth_call', [{ to: REGISTRY, data }, 'latest'])));
  }
  console.log(`Chain read (${RPC}, registry ${REGISTRY}): ${count} deposits on-chain.`);
} catch (e) {
  console.error('ERROR: chain read failed (is the tunnel/RPC up?): ' + e.message);
  process.exit(2);
}

const ITEM_TYPES = { generic: 'silver round (generic)', eagle: 'silver round (eagle)', britannia: 'silver round (britannia)', 'other-1oz-round': 'silver round (other)' };
const plan = [];
for (const e of ready) {
  if (onChain.has(e.registryId)) { console.log(`SKIP ${e.registryId}: already registered on-chain.`); continue; }
  plan.push({
    serial: e.registryId,
    itemType: ITEM_TYPES[e.type] || `silver round (${e.type})`,
    weightGrams: Math.round(Number(e.weightGrams)),
    purityBps: Number(e.purityBps),
    photoHash: e.photoSha256.startsWith('0x') ? e.photoSha256 : '0x' + e.photoSha256,
    counterId: COUNTER_ID,
  });
}

if (!opt.execute) {
  console.log(`\nDRY-RUN — would send ${plan.length} registerDeposit call(s), sending nothing:`);
  for (const p of plan) console.log(`  registerDeposit("${p.serial}", "${p.itemType}", ${p.weightGrams}, ${p.purityBps}, ${p.photoHash}, "${p.counterId}") -> ${REGISTRY}`);
  console.log('Re-run with --execute to send.');
  process.exit(0);
}

// --- Execute ------------------------------------------------------------------
const key = process.env[opt.keyEnv];
if (!key) { console.error(`ERROR: --execute needs the counter private key in env ${opt.keyEnv} (never embedded, never in the manifest).`); process.exit(2); }
let cast = 'cast';
try { execFileSync('cast', ['--version'], { stdio: 'pipe' }); }
catch { cast = process.env.HOME + '/.foundry/bin/cast'; }
for (const p of plan) {
  const out = execFileSync(cast, ['send', REGISTRY,
    'registerDeposit(string,string,uint256,uint256,bytes32,string)',
    p.serial, p.itemType, String(p.weightGrams), String(p.purityBps), p.photoHash, p.counterId,
    '--rpc-url', RPC, '--private-key', key, '--gas-price', '0', '--priority-gas-price', '0', '--json'],
    { encoding: 'utf8' });
  const receipt = JSON.parse(out);
  console.log(`REGISTERED ${p.serial}: tx ${receipt.transactionHash} (block ${parseInt(receipt.blockNumber, 16)})`);
}
console.log(`Done: ${plan.length} registered, ${ready.length - plan.length} already on-chain, ${notReady.length} not ready.`);
