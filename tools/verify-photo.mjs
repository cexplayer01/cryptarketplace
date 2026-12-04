// verify-photo — prove a photo copy against a Cryptarketplace deposit.
//
// James's ruling (2026-12-04): deposit photos are NEVER hosted centrally
// by the project — a single photo host is a single shutdown point. The
// on-chain photoHash is the address: counters keep their originals, any
// mirror may hold copies, and ANY copy can be proven with this tool.
//
// Usage:
//   node tools/verify-photo.mjs <photo-file> <deposit-id> [options]
// Options:
//   --rpc <url>        JSON-RPC endpoint (default: env RPC_URL, else
//                      http://127.0.0.1:18545 — the VM's Besu tunnel)
//   --registry <addr>  DepositRegistry address (default: env REGISTRY,
//                      else the Besu chain-76141 registry)
//   --quiet            print only the verdict word
//
// Output: the deposit's serial/counter, both hashes, and a verdict:
//   MATCH    — this file is byte-identical to the photo whose hash was
//              recorded on-chain at deposit time.
//   NO MATCH — it is not. A re-encoded, resized, edited, or substituted
//              photo does not match; only the exact bytes do.
// Exit code: 0 = MATCH, 1 = NO MATCH, 2 = error (no such deposit,
// RPC unreachable, unreadable file).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = { quiet: false };
const positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--rpc') opt.rpc = args[++i];
  else if (args[i] === '--registry') opt.registry = args[++i];
  else if (args[i] === '--quiet') opt.quiet = true;
  else positional.push(args[i]);
}
const [file, idStr] = positional;
if (!file || idStr === undefined) {
  console.error('usage: node tools/verify-photo.mjs <photo-file> <deposit-id> [--rpc URL] [--registry ADDR] [--quiet]');
  process.exit(2);
}
const RPC = opt.rpc || process.env.RPC_URL || 'http://127.0.0.1:18545';
const REGISTRY = opt.registry || process.env.REGISTRY || '0x959922bE3CAee4b8Cd9a407cc3ac1C251C2007B1';
const id = BigInt(idStr);

let bytes;
try { bytes = readFileSync(file); }
catch (e) { console.error('ERROR: cannot read photo file: ' + e.message); process.exit(2); }
const fileHash = '0x' + createHash('sha256').update(bytes).digest('hex');

async function rpc(method, params) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(method + ': ' + JSON.stringify(j.error));
  return j.result;
}
const sel = (sig) => '0x' + createHash('keccak-256').update(sig).digest('hex').slice(0, 8);
const call = (data) => rpc('eth_call', [{ to: REGISTRY, data }, 'latest']);

let count;
try { count = BigInt(await call(sel('depositCount()'))); }
catch (e) { console.error('ERROR: registry unreachable at ' + RPC + ': ' + e.message); process.exit(2); }
if (id >= count) { console.error(`ERROR: no deposit ${id} (registry holds ${count})`); process.exit(2); }

// getDeposit returns (string,string,uint256,uint256,bytes32,string,
// address,uint256,bool). The two leading strings are dynamic (offset
// words); photoHash is a static bytes32 and sits inline at word 4.
const ret = await call(sel('getDeposit(uint256)') + id.toString(16).padStart(64, '0'));
const buf = Buffer.from(ret.slice(2), 'hex');
const word = (i) => buf.subarray(i * 32, i * 32 + 32);
const onChainHash = '0x' + word(4).toString('hex');
const strAt = (off) => {
  const len = Number(BigInt('0x' + buf.subarray(off, off + 32).toString('hex')));
  return buf.subarray(off + 32, off + 32 + len).toString('utf8');
};
const off0 = Number(BigInt('0x' + word(0).toString('hex')));
const off5 = Number(BigInt('0x' + word(5).toString('hex')));
const serial = strAt(off0);
const counterId = strAt(off5);
const consumed = BigInt('0x' + word(8).toString('hex')) !== 0n;

const match = fileHash.toLowerCase() === onChainHash.toLowerCase();
if (!opt.quiet) {
  console.log(`deposit ${id}: serial ${serial} · counter ${counterId} · ${consumed ? 'consumed (mint issued)' : 'open'}`);
  console.log(`registry: ${REGISTRY} via ${RPC}`);
  console.log(`file sha256:    ${fileHash}`);
  console.log(`on-chain hash:  ${onChainHash}`);
}
console.log(match ? 'MATCH' : 'NO MATCH');
process.exit(match ? 0 : 1);
