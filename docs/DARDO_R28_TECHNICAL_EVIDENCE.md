# R28 technical evidence

Source of truth for public UI and submission: [devnet-evidence.json](../apps/web/app/r07/alpha/devnet-evidence.json). Initial historical minimum: 5 documented successful finalized Devnet transactions (4 pilot trades, 1 risk policy renewal). Prior owner-provided finality/receipt reconciliation at slots 530248112 and 530261008–530268525; stopped runtime through 530269147. Exact snapshot UTC not available in checkpoint. No fresh RPC confirmation in this environment (DNS failure). Do not treat this as complete history. Zero oracle or keeper entries in the seed manifest are not proof of absence. Source: DARDO_CONTINUIDAD.md on continuity branch and docs/BETA_DEVNET_EVIDENCE.md on review/hybrid-clearing. 93 Beta offline checks at P0E are separate from Devnet.

Run read-only collector in an authorized environment:
```bash
read -r -s -p "Existing Devnet RPC HTTPS URL (hidden): " DARDO_EVIDENCE_RPC; echo
export DARDO_EVIDENCE_RPC
node scripts/reconcile-submission-devnet.mjs "$HOME/dardo-r28-evidence"
unset DARDO_EVIDENCE_RPC
```
Uses only getGenesisHash, getSlot, getSignaturesForAddress, getTransaction. Known program ID from Rust declare_id and deployment manifest, no keypairs. Bounded at 6500 calls, 12 history pages, 4 concurrent tx requests and paced starts. Known signatures first; finality, meta.err null, unique signature, cutoff, date, actual instruction program attribution; Anchor instruction discriminator categorization; loader only when instruction directly references the program. Explicit omissions: unknown program IDs, unattached loader buffers, missing/null historical tx, failed transactions, time unavailable, outside date interval, provider retention, unknown instruction category. Versioned tx parsed account keys and inner instructions handled. No assumption that settle instruction proves liquidation. Inspect JSON/CSV/Markdown output; verify all five historical seeds, review coverage and classification before replacing public manifest. No secret URL printed or written. Do not publish private endpoint or local runtime files.

No new audit, Mainnet, trading volume, user count or uptime claim.

Full Devnet genesis hash checked against Solana's genesis configuration (https://github.com/solana-labs/solana/blob/master/sdk/src/genesis_config.rs): EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG. Keeper-specific category requires documented keeper signer. Synthetic fixture tests are part of the Alpha offline acceptance suite.

R30: input accepts a full HTTPS URL or hostname plus path/query, strips pasted surrounding whitespace/quotes, rejects invalid URL with a generic non-secret error. Use a complete Devnet endpoint from the Helius dashboard, not an API key alone. Never paste credential in chat. No new RPC snapshot was produced by the failed run.

## R31 — submission snapshot (owner RPC run)
2026-12-08T08:23:25.350Z, finalized cutoff slot 530761201. 6,484 minimum verified successful finalized transactions: 6,470 oracle, 4 trading, 10 protocol, 0 keeper-signed settlement identified, 0 other. 6,500 calls, 12 pages, 12,000 candidates, two budget-exhausted transaction requests, history incomplete, all five historical seeds recovered. The user supplied the collector summary, not the full JSON/CSV; the public summary preserves the five prior receipt links and explicitly discloses the limited receipt attachment. Do not imply total historical count, live users, volume or continuous uptime. Complete report remains at ~/dardo-r28-evidence/devnet-evidence.json and .csv; import only after inspection of signatures, deduplication, totals and public-only fields. No additional RPC reads performed.

## R32 — complete report offline validation
Owner supplied devnet-evidence.json (3,234,813 bytes; SHA-256 5daf4a6e633cc0e68b42ca1b7a6b4619ef55439b8ea0e43aa98b5b97ca89417c). Parsed all 6,484 entries; 6,484 unique signatures; all FINALIZED_OK; categories match (6,470 oracle, 10 protocol, 4 trading); base58 signature format, Explorer URL consistency and cutoff bounds pass. Slot range 529634224–530269060. This validates report consistency, not fresh independent RPC finality. Full report stays separate from the browser bundle; lightweight manifest stores checksum and five links. Bounded history remains incomplete.
