# ClaimBridge 🌉

**Auditable aid distribution on Stellar claimable balances.**

NGOs and donors issue aid as time-bound *claimable balances*: recipients claim
with any Stellar wallet — no pre-funded account, no bank, no intermediary.
Unclaimed aid automatically becomes reclaimable by the donor after the
deadline. Every issuance, claim and reclaim is a public Stellar transaction,
so donors, auditors and recipients share one verifiable ledger.

Built from scratch for **Stellar Hacks: Full Orbit** (DoraHacks, Dec 2026).

**Live demo (Stellar testnet, runs in your browser):** https://twylnggyx-code.github.io/claimbridge/

The demo in [`docs/index.html`](docs/index.html) is a static, client-side build of the same flow (CSV import → claim link + QR → claim → expiry reclaim → audit CSV/JSON export) so it can be hosted on GitHub Pages; `server.js` is the equivalent Node/Express implementation.

## Why claimable balances

- **No wallet upfront** — aid can be issued to an address before the
  recipient ever opens an account.
- **Time-bound by protocol** — claim predicates (`predicateBeforeRelativeTime`)
  enforce the deadline on-chain; the donor is a second claimant who can only
  reclaim *after* expiry. No custodian, no trust in the platform.
- **Fully auditable** — pool issuance, each claim, and unclaimed balances are
  queryable on Horizon / stellar.expert by anyone.
- **Cheap** — one transaction issues a whole pool (multiple operations);
  fees are fractions of a cent, settlement in ~5 seconds.

## Run it

```bash
npm install
npm start          # http://localhost:3210
npm run demo       # end-to-end: create pool -> claim -> audit (testnet)
```

Demo uses ephemeral testnet keypairs (Friendbot-funded, in-memory only).
No real funds, no secrets in the repo.

## API

| Endpoint | Description |
|---|---|
| `POST /api/pool` | Issue a pool: `{amounts:[25,25,25], deadlineSec:3600}` → pool id, issue tx, per-recipient claim link + QR |
| `POST /api/pool/csv` | Issue from CSV (`name,amount,deadlineSec` per row, max 50) — per-recipient amounts and deadlines |
| `GET /claim/:id/:index` | Shareable recipient claim page (the QR/link target) |
| `POST /api/pool/:id/claim` | Recipient claims: `{index:0}` → claim tx hash, new balance |
| `POST /api/pool/:id/reclaim` | Donor reclaims an expired unclaimed balance: `{index:0}` |
| `GET /api/pool/:id` | Public audit view, cross-checked against Horizon |
| `GET /api/pool/:id/export?format=csv` | Audit export (CSV or JSON): issue/claim/reclaim tx per recipient |

## Verified on Stellar testnet

- Pool issuance (3 × 25 XLM claimable balances, 1h deadline):
  `fd857f39ae2c667db9e48ed7a9b49579ae896719e42efcab172b6cf6c50a81df`
- Recipient claim: `31807fc5dda6016991f07d901babc7b8fe230333a3f794206d1a768c8a3a3925`
- Explorer: https://stellar.expert/explorer/testnet/tx/fd857f39ae2c667db9e48ed7a9b49579ae896719e42efcab172b6cf6c50a81df
- CSV pool + claim link/QR + expiry reclaim + audit export (2026-12-17):
  issue `79616ea0edd23e21b52817246eb8ac3fea00c6ef0d1e5848faf22cd59617d61a`,
  claim `e9944114687d079eb34970cdfebec815eeac25e2f0a24e6216e1352af3024ede`,
  donor reclaim after 12s deadline `f48cba9a5c8e295d0b8099382a93cf0afb92400f31c2843c7612f7de8ed5656e`

## Roadmap (hackathon window)

- Anchor off-ramp guidance (SEP-24) so recipients can cash out locally
- Mainnet-ready config (asset choice: XLM / USDC via trustlines)

## License

MIT
