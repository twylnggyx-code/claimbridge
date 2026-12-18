// ClaimBridge — auditable aid distribution on Stellar claimable balances.
// Donors issue time-bound claimable balances; recipients claim with no
// pre-funded wallet; unclaimed aid becomes reclaimable by the donor after
// the deadline. Every step is a public Stellar transaction.
// Demo keys are ephemeral testnet keypairs held in memory only.
import express from 'express';
import * as StellarSdk from '@stellar/stellar-sdk';
import QRCode from 'qrcode';

const HORIZON = 'https://horizon-testnet.stellar.org';
const server = new StellarSdk.Horizon.Server(HORIZON);
const NETWORK = StellarSdk.Networks.TESTNET;
const app = express();
app.use(express.json());
app.use(express.text({type:'text/csv',limit:'256kb'}));
app.use(express.static('public'));

const pools = new Map(); // id -> {donor, recipients:[{kp, amount, balanceId, status}], deadlineSec}

async function friendbot(pub) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${pub}`);
  if (!r.ok) throw new Error('friendbot failed');
}
async function submit(kp, ops, memo) {
  const acct = await server.loadAccount(kp.publicKey());
  const txb = new StellarSdk.TransactionBuilder(acct, { fee: StellarSdk.BASE_FEE, networkPassphrase: NETWORK });
  ops.forEach(op => txb.addOperation(op));
  if (memo) txb.addMemo(StellarSdk.Memo.text(memo.slice(0, 28)));
  const tx = txb.setTimeout(60).build();
  tx.sign(kp);
  return server.submitTransaction(tx);
}

// Parse recipient CSV: header name,amount,deadlineSec (deadlineSec optional).
export function parseRecipientCsv(text) {
  const lines = String(text).trim().split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) throw new Error('empty CSV');
  const head = lines[0].split(',').map(h => h.trim().toLowerCase());
  const rows = head.includes('amount') ? lines.slice(1) : lines;
  const col = n => head.indexOf(n);
  return rows.map((line, i) => {
    const c = line.split(',').map(x => x.trim());
    const amount = Number(c[col('amount') >= 0 ? col('amount') : 1]);
    const deadlineSec = Number(c[col('deadlinesec') >= 0 ? col('deadlinesec') : 2]) || 3600;
    const name = (col('name') >= 0 ? c[col('name')] : c[0]) || `recipient-${i+1}`;
    if (!Number.isFinite(amount) || amount <= 0) throw new Error(`CSV row ${i+1}: amount must be > 0`);
    if (!Number.isInteger(deadlineSec) || deadlineSec < 5) throw new Error(`CSV row ${i+1}: deadlineSec must be an integer >= 5`);
    return { name, amount, deadlineSec };
  });
}

async function createPool(specs) {
  const donor = StellarSdk.Keypair.random();
  await friendbot(donor.publicKey());
  const recipients = specs.map(sp => ({ ...sp, kp: StellarSdk.Keypair.random(), balanceId: null, status: 'issued', claimTx: null, reclaimTx: null }));
  const ops = recipients.map(r => StellarSdk.Operation.createClaimableBalance({
    asset: StellarSdk.Asset.native(), amount: String(r.amount),
    claimants: [
      new StellarSdk.Claimant(r.kp.publicKey(), StellarSdk.Claimant.predicateBeforeRelativeTime(String(r.deadlineSec))),
      new StellarSdk.Claimant(donor.publicKey(), StellarSdk.Claimant.predicateNot(StellarSdk.Claimant.predicateBeforeRelativeTime(String(r.deadlineSec)))),
    ],
  }));
  const tx = await submit(donor, ops, 'ClaimBridge aid pool');
  const effects = await server.effects().forTransaction(tx.hash).limit(100).call();
  const created = effects.records.filter(e => e.type === 'claimable_balance_created');
  recipients.forEach((r, i) => { r.balanceId = created[i]?.balance_id; });
  const id = tx.hash.slice(0, 12);
  const pool = { donor, recipients, txHash: tx.hash, createdAt: new Date().toISOString() };
  pools.set(id, pool);
  return { id, pool };
}

async function poolView(id, pool, base='') {
  return { poolId: id, txHash: pool.txHash, donor: pool.donor.publicKey(), createdAt: pool.createdAt,
    recipients: await Promise.all(pool.recipients.map(async (r, i) => {
      const claimUrl = `${base}/claim/${id}/${i}`;
      return { index: i, name: r.name || `recipient-${i+1}`, address: r.kp.publicKey(), amount: r.amount,
        deadlineSec: r.deadlineSec, balanceId: r.balanceId, status: r.status,
        claimUrl, qrDataUrl: await QRCode.toDataURL(claimUrl, { width: 180, margin: 1 }) };
    })) };
}

// Create an aid pool from JSON amounts or a recipient CSV.
app.post('/api/pool', async (req, res) => {
  try {
    const specs = req.body?.csv ? parseRecipientCsv(req.body.csv)
      : (req.body?.amounts || [25,25,25]).map((amount,i)=>({name:`recipient-${i+1}`,amount,deadlineSec:req.body?.deadlineSec||3600}));
    if (specs.length > 50) return res.status(400).json({error:'max 50 recipients per pool'});
    const { id, pool } = await createPool(specs);
    res.json(await poolView(id, pool, `${req.protocol}://${req.get('host')}`));
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/pool/csv', async (req, res) => {
  try {
    const specs = parseRecipientCsv(req.body);
    if (specs.length > 50) return res.status(400).json({error:'max 50 recipients per pool'});
    const { id, pool } = await createPool(specs);
    res.json(await poolView(id, pool, `${req.protocol}://${req.get('host')}`));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Shareable claim link target: a minimal page a recipient opens from QR/link.
app.get('/claim/:id/:index', (req, res) => {
  const pool = pools.get(req.params.id); const r = pool?.recipients[Number(req.params.index)];
  if (!r) return res.status(404).send('Claim link not found or pool expired from demo memory.');
  res.type('html').send(`<!doctype html><meta charset="utf-8"><title>Claim your aid</title>
<body style="font-family:system-ui;max-width:560px;margin:40px auto;padding:0 16px">
<h1>🌉 ClaimBridge</h1><p><b>${r.amount} XLM</b> of aid is reserved for <b>${String(r.name||'you').replace(/[<>&"]/g,'')}</b> on Stellar testnet.</p>
<p>Balance ID: <code>${r.balanceId}</code><br>Claim within ${r.deadlineSec}s of issuance; after that the donor can reclaim it on-chain.</p>
<button id="b" style="background:#f5c518;border:0;padding:12px 20px;border-radius:8px;font-weight:700">Claim now (demo wallet)</button>
<pre id="o"></pre><script>document.getElementById('b').onclick=async()=>{const r=await fetch('/api/pool/${req.params.id}/claim',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({index:${Number(req.params.index)}})});document.getElementById('o').textContent=JSON.stringify(await r.json(),null,2);};</script></body>`);
});

// Recipient claims their aid (account auto-created via Friendbot in demo;
// on mainnet any Stellar wallet can claim).
app.post('/api/pool/:id/claim', async (req, res) => {
  try {
    const pool = pools.get(req.params.id);
    if (!pool) return res.status(404).json({ error: 'pool not found' });
    const r = pool.recipients[req.body.index ?? 0];
    if (!r || r.status !== 'issued') return res.status(400).json({ error: 'nothing to claim' });
    await friendbot(r.kp.publicKey());
    const tx = await submit(r.kp, [StellarSdk.Operation.claimClaimableBalance({ balanceId: r.balanceId })], 'ClaimBridge claim');
    r.status = 'claimed'; r.claimTx = tx.hash;
    const acct = await server.loadAccount(r.kp.publicKey());
    res.json({ txHash: tx.hash, recipient: r.kp.publicKey(), balance: acct.balances[0].balance });
  } catch (e) { res.status(500).json({ error: e.message }); }
});


// Donor reclaims one expired, unclaimed balance (predicate opens after deadline).
app.post('/api/pool/:id/reclaim', async (req, res) => {
  try {
    const pool = pools.get(req.params.id);
    if (!pool) return res.status(404).json({ error: 'pool not found' });
    const r = pool.recipients[req.body.index ?? 0];
    if (!r || r.status !== 'issued') return res.status(400).json({ error: 'nothing to reclaim' });
    const tx = await submit(pool.donor, [StellarSdk.Operation.claimClaimableBalance({ balanceId: r.balanceId })], 'ClaimBridge reclaim');
    r.status = 'reclaimed'; r.reclaimTx = tx.hash;
    res.json({ txHash: tx.hash, donor: pool.donor.publicKey(), amount: r.amount, status: r.status });
  } catch (e) { res.status(500).json({ error: e.response?.data?.extras?.result_codes?.operations?.join(',') || e.message }); }
});

// Audit export for donors/auditors: JSON by default, ?format=csv for spreadsheets.
app.get('/api/pool/:id/export', async (req, res) => {
  const pool = pools.get(req.params.id);
  if (!pool) return res.status(404).json({ error: 'pool not found' });
  const rows = pool.recipients.map((r,i)=>({poolId:req.params.id,index:i,name:r.name||'',address:r.kp.publicKey(),
    amountXLM:r.amount,deadlineSec:r.deadlineSec,balanceId:r.balanceId,status:r.status,
    issueTx:pool.txHash,claimTx:r.claimTx||'',reclaimTx:r.reclaimTx||''}));
  if (req.query.format === 'csv') {
    const head = Object.keys(rows[0]);
    const esc = v => `"${String(v).replace(/"/g,'""')}"`;
    res.type('text/csv').set('content-disposition',`attachment; filename="claimbridge-${req.params.id}.csv"`)
      .send([head.join(','),...rows.map(r=>head.map(h=>esc(r[h])).join(','))].join('\n'));
  } else res.json({ poolId:req.params.id, exportedAt:new Date().toISOString(), rows });
});

// Public audit view: pool state straight from Horizon.
app.get('/api/pool/:id', async (req, res) => {
  const pool = pools.get(req.params.id);
  if (!pool) return res.status(404).json({ error: 'pool not found' });
  const checks = await Promise.all(pool.recipients.map(async r => {
    let onChain = 'unknown';
    try { await server.claimableBalances().claimableBalance(r.balanceId).call(); onChain = 'unclaimed'; }
    catch { onChain = 'claimed-or-reclaimed'; }
    return { name: r.name||'', address: r.kp.publicKey(), amount: r.amount, deadlineSec: r.deadlineSec, balanceId: r.balanceId, status: r.status, onChain };
  }));
  res.json({ poolId: req.params.id, txHash: pool.txHash, donor: pool.donor.publicKey(), recipients: checks });
});

const port = process.env.PORT || 3210;
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href)
  app.listen(port, () => console.log(`ClaimBridge on http://localhost:${port}`));
export { app };
