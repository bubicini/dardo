# Gate 3A — Dardo local oracle and settlement integration

- SDK builders use the generated IDL, BigInt inputs and canonical account
  derivation for fixture price publication, open, voluntary close and
  permissionless settlement. Anchor errors and events can be decoded by callers.
- The fixture oracle adapter binds a market and publisher to an ordered replay.
  The replay validates the complete labelled scenario before the first write.
  Offsets are logical. The caller can drive a clock or schedule, and the
  on-chain fixture feed records its own reception time.
- The keeper runs a bounded pass over caller-supplied position identities, with
  one confirmed snapshot per position on Agave. It checks the identities,
  program ownership, freshness and V2 quote before submitting for KO or CAP.
  Callers provide confirmed submission and handle retry policy. A competing
  keeper or price change can still invalidate the transaction. Settlement uses
  the mark validated on chain at execution. It provides no timing guarantee.
- The LiteSVM and Agave scenarios use the SDK, oracle adapter and keeper with
  the Gate 2 SBF. They verify conservation, authorization, successful CAP and
  KO, and skipping voluntary or substituted candidates. LiteSVM also checks
  expired marks. Replay unit tests cover sequencing, invalid input before
  publication, stopping on a failed write and the zero reward after a margin
  exhaustion gap. `pnpm verify` runs these checks with the full prior suite.

Both SBF artifacts retain the Gate 2 boundary. This block changes no on-chain
instructions, so the Solana MCP Rust autofixer did not apply. The default
artifact still fails closed on fixture market initialization. Gate 3B owns
the non-experimental initialization path with the authenticated oracle,
weighted TWAP, breakers, live risk inputs and restricted sessions. Live
single-source leverage remains capped at 10x in the specification. 100x is
reserved for fixtures or eligible sources. Helius and OrbitFlare remain deferred.

PASS. Both rebuilt SBF SHA-256 digests match the Gate 2 checkpoint.
