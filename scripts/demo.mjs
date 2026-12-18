// End-to-end demo against a running server: create pool -> claim -> audit.
const base = process.env.BASE || 'http://localhost:3210';
const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
const pool = await post('/api/pool', { amounts: [25, 25, 25], deadlineSec: 3600 });
console.log('pool', pool.poolId, 'issue tx', pool.txHash);
console.log('recipients', pool.recipients.map(r => `${r.amount} XLM -> ${r.address.slice(0, 8)}… balance ${r.balanceId?.slice(0, 16)}…`));
const claim = await post(`/api/pool/${pool.poolId}/claim`, { index: 0 });
console.log('claim tx', claim.txHash, 'recipient balance', claim.balance);
const audit = await (await fetch(`${base}/api/pool/${pool.poolId}`)).json();
console.log('audit', audit.recipients.map(r => `${r.status}/${r.onChain}`).join(', '));
console.log('explorer: https://stellar.expert/explorer/testnet/tx/' + pool.txHash);
