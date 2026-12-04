// Mock JSON-RPC chain for testing gen-ledger.mjs v2 without a PC chain.
// Serves a canned world matching the real ledger's shape:
//   premine mint 1,000,000 DUST to operator (block 2), a 1-DUST test burn
//   (block 18, so supply reconciles at 999,999), the real 5 drips.
// Usage: node test/mock-chain.mjs [PORT]   (default 18545)
import { createServer } from 'node:http';

const E18 = 10n ** 18n;
const TOKEN = '0x4d7747cfcd9549adf7045e98977ead8bd86d7a24';
const OPERATOR = '0x4329ae6ee6f79bd153340aa25e2eD5d18AAb18E1';
const C01 = '0xd41eab064a9f2071ca088910464f2fc8b51ad7a0';
const C02 = '0xfbbe72869eba1f4b498429e17dcf4d4e25e9b569';
const ZERO = '0x0000000000000000000000000000000000000000';
const FAUCETS = {
  '0xd1b9a47cb939c1fb894f577c0888abd3677b9808': { bal: 799979n * E18, drips: [[9, C01, 10n], [11, C02, 10n]] },
  '0xa25a8bf19b2b622d14174b6fd2c930bc9a437268': { bal: 99950n * E18, drips: [[13, C01, 25n], [15, C02, 25n]] },
  '0x9fd113de404a483680ad679080cfafaf3bf3d243': { bal: 99995n * E18, drips: [[17, C01, 5n]] },
};
const BALANCES = { [OPERATOR]: 0n, [C01]: 41n * E18, [C02]: 35n * E18 + 999999n * 0n, ...Object.fromEntries(Object.entries(FAUCETS).map(([a, f]) => [a, f.bal])) };
BALANCES[C02] = 35n * E18;
const SUPPLY = 999999n * E18;
const HEAD = 19;
const TOPIC_DRIP = process.env.TOPIC_DRIP || '0x' + 'aa'.repeat(32);
const TOPIC_TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

const topicAddr = (a) => '0x' + '0'.repeat(24) + a.slice(2);
const dataAmt = (n) => '0x' + n.toString(16).padStart(64, '0');
const tx = (n) => '0x' + n.toString(16).padStart(64, '0');

function logsFor(address, topics) {
  const out = [];
  const want = (topics && topics[0] || '').toLowerCase();
  if (want === TOPIC_DRIP.toLowerCase()) {
    const f = FAUCETS[address.toLowerCase()];
    if (f) for (const [block, to, amt] of f.drips)
      out.push({ blockNumber: '0x' + block.toString(16), transactionHash: tx(block * 7 + 1), topics: [TOPIC_DRIP, topicAddr(to)], data: dataAmt(amt * E18) });
  } else if (want === TOPIC_TRANSFER.toLowerCase() && address.toLowerCase() === TOKEN) {
    out.push({ blockNumber: '0x2', transactionHash: tx(21), topics: [TOPIC_TRANSFER, topicAddr(ZERO), topicAddr(OPERATOR)], data: dataAmt(1000000n * E18) });
    out.push({ blockNumber: '0x3', transactionHash: tx(22), topics: [TOPIC_TRANSFER, topicAddr(OPERATOR), topicAddr(C01)], data: dataAmt(1n * E18) });
    out.push({ blockNumber: '0x12', transactionHash: tx(23), topics: [TOPIC_TRANSFER, topicAddr(C01), topicAddr(ZERO)], data: dataAmt(1n * E18) });
  }
  return out;
}

const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    const { method, params } = JSON.parse(body);
    let result;
    if (method === 'eth_chainId') result = '0x' + (76140).toString(16);
    else if (method === 'eth_blockNumber') result = '0x' + HEAD.toString(16);
    else if (method === 'eth_getBlockByNumber') result = { timestamp: '0x' + (1764556800).toString(16) };
    else if (method === 'eth_getLogs') result = logsFor(params[0].address, params[0].topics);
    else if (method === 'eth_call') {
      const data = params[0].data;
      if (data.startsWith('0x18160ddd')) result = dataAmt(SUPPLY);
      else if (data.startsWith('0x70a08231')) {
        const a = '0x' + data.slice(34).toLowerCase();
        result = dataAmt(BALANCES[a] ?? 0n);
      } else result = dataAmt(0n);
    } else { res.writeHead(400); return res.end('{}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
  });
});
server.listen(process.env.PORT || 18545, '127.0.0.1', () => console.log('mock chain on ' + (process.env.PORT || 18545)));
