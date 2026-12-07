import { createHash } from "node:crypto";
import { receiptPrefetch } from "./receipt-prefetch.mjs";
import { PublicKey } from "@solana/web3.js";
import { AMM, PUMP, WSOL, TOKEN, TOKEN_2022, canonicalPool, decodeSnapshot, decodeObservationSnapshot } from "../live/pumpswap.mjs";
import { assert, decodeSwaps, metadataAddress, migrationProof, tokenMetadata, TROLL, TROLL_MIGRATION, IDL_REVISION } from "./wire.mjs";

const loader = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const genesis = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const programs = [PUMP, AMM];
const dataAddresses = programs.map(program => PublicKey.findProgramAddressSync([program.toBuffer()], loader)[0]);
const global = PublicKey.findProgramAddressSync([Buffer.from("global")], PUMP)[0];
const finalized = { commitment: "finalized" };
const methods = new Set(["getGenesisHash", "getMultipleAccounts", "getAccountInfo", "getProgramAccountsV2", "getSignaturesForAddress", "getTransactionsForAddress", "getTransaction", "getBlock", "getSlot", "getBlockTime"]);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// Solana accounts can be up to 10 MiB; base64 for a full account can
// exceed the bounded RPC response size. Read immutable finalized revisions
// in 2 MiB slices and bracket the hash with ProgramData header checks.
const programChunk = 2 * 1024 * 1024;
const maxProgramData = 10 * 1024 * 1024;
const signaturePattern = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const historyPage = 12;
const known = new Map([[TROLL, TROLL_MIGRATION],["DLGRpmkMGr7J4KD1xR5x2XjaGeQH64PLFQkyxNNSpump","3YVjsQYBiCMhLkKXmdML8zEYNpD21QXF3E9c2nGYNkP7qmeoW8duwKLz68KmZKaJTbs3DNv2uQVGfPLtniffRc37"]]);
class UnsupportedDiscoveryCandidate extends Error {}
const unsupportedLayouts = new Set(["unsupported-mint", "unsupported-pool-layout", "unsupported-pool-mode", "invalid-token-2022-layout", "invalid-token-2022-metadata", "empty-or-dust-reserves", "swaps-disabled", "unbacked-quote-reserve", "out-of-range-price-or-depth", "invalid-vault", "unbacked-wsol", "noncanonical-pool"]);
class ProviderError extends Error {
  constructor(reason, delay) { super(reason); this.delay = delay; }
}

async function json(response, ceiling) {
  if (!response.body) throw new Error("missing-response-body");
  const reader = response.body.getReader();
  const bytes = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      assert(length <= ceiling, "rpc-response-too-large");
      bytes.push(value);
    }
    return JSON.parse(Buffer.concat(bytes, length).toString("utf8"));
  } finally { await reader.cancel().catch(() => {}); }
}

export function mainnetRead(token, governor, request = fetch) {
  assert(token && governor, "developer-mainnet-unconfigured");
  const endpoint = new URL("https://mainnet.helius-rpc.com/");
  endpoint.searchParams.set("api-key", token);
  let chainVerified = false, sequence = 0, active = 0, blockedUntil = 0, errors = 0;
  const inflight = new Map();
  const queue = [];
  function drain() {
    while (active < 4 && queue.length) {
      const job = queue.shift();
      active++;
      void requestRead(job.method, job.params, job.priority, job.deadline).then(job.resolve, job.reject).finally(() => {
        active--;
        drain();
      });
    }
  }
  async function requestRead(method, params, priority, deadline) {
    const limit = method === "getAccountInfo" ? 8_000_000 : 3_000_000;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() >= deadline || Date.now() < blockedUntil) throw new Error("rpc-circuit-open");
      const deny = governor.take(method, params, priority);
      if (deny === "credit_budget") throw new Error(deny);
      if (deny) { await wait(250 + Math.floor(Math.random() * 100)); continue; }
      try {
        const id = ++sequence;
        const res = await request(endpoint, {
          method: "POST", redirect: "error", headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
          signal: AbortSignal.timeout(Math.max(1, Math.min(4000, deadline - Date.now()))),
        }).catch(() => { throw new ProviderError("mainnet-rpc-transport", 100); });
        if (!res.ok) {
          void res.body?.cancel().catch(() => {});
          if (res.status === 401 || res.status === 403) {
            blockedUntil = Date.now() + 60_000;
            throw new Error("mainnet-rpc-http-" + res.status);
          }
          const retryAfter = res.headers.get("retry-after");
          const delay = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 :
            retryAfter ? Math.max(0, Date.parse(retryAfter) - Date.now()) : 0;
          if (res.status === 429 || res.status >= 500) throw new ProviderError("mainnet-rpc-http-" + res.status, delay || 100);
          throw new Error("mainnet-rpc-http-" + res.status);
        }
        const reply = await json(res, limit);
        assert(reply?.jsonrpc === "2.0" && reply.id === id && (("error" in reply) !== ("result" in reply)), "rpc-envelope");
        if ([-32005, -32016].includes(reply.error?.code)) throw new ProviderError("mainnet-rpc-busy", 100);
        if (reply.error) {
          const error = new Error("mainnet-rpc-rejected");
          if (Number.isSafeInteger(reply.error.code)) error.rpcCode = reply.error.code;
          throw error;
        }
        errors = 0;
        return reply.result;
      } catch (error) {
        if (!(error instanceof ProviderError)) throw error;
        const delay = Math.max(error.delay, 150 * 2 ** attempt + Math.floor(Math.random() * 100));
        if (++errors >= 3 || error.delay >= 1000) blockedUntil = Date.now() + Math.max(delay, errors >= 3 ? 5000 : 0);
        if (attempt === 2 || blockedUntil > Date.now() || Date.now() + delay >= deadline) throw error;
        await wait(delay);
      }
    }
    throw new Error("rate_budget");
  }

  return async (method, params = [], priority = 2) => {
    assert(methods.has(method), "mainnet-read-only");
    if (!chainVerified && method !== "getGenesisHash") throw new Error("mainnet-genesis-unverified");
    const key = JSON.stringify([method, params]);
    if (inflight.has(key)) return inflight.get(key);
    assert(queue.length < 24, "rpc-queue-full");
    const task = new Promise((resolve, reject) => {
      queue.push({ method, params, priority, deadline: Date.now() + 9000, resolve, reject });
      queue.sort((a, b) => a.priority - b.priority);
      drain();
    }).then(result => {
      if (method === "getGenesisHash") {
        assert(result === genesis, "wrong-mainnet-genesis");
        chainVerified = true;
      }
      return result;
    }).finally(() => inflight.delete(key));
    inflight.set(key, task);
    return task;
  };
}

function info(raw) {
  if (!raw) return null;
  assert(raw.data?.[1] === "base64", "invalid-account-encoding");
  return { ...raw, owner: new PublicKey(raw.owner), data: Buffer.from(raw.data[0], "base64") };
}

export function compatibility(rpc, pins, clock = Date.now, capturePrograms = null, pinnedAlternate = false) {
  // Alternate program lists are fingerprint-only; never authorize them using existing Pump pins.
  const programs = capturePrograms ?? [PUMP, AMM];
  assert(Array.isArray(programs) && programs.length > 0 && programs.length <= 2 &&
    programs.every(p => p instanceof PublicKey) && new Set(programs.map(String)).size === programs.length, "invalid-capture-programs");
  const dataAddresses = programs.map(program => PublicKey.findProgramAddressSync([program.toBuffer()], loader)[0]);
  const verified = new Map();
  let previousSlot = 0;
  let checking;
  const source = async (capture = false) => {
    assert(!capturePrograms || capture || pinnedAlternate, "fingerprint-only-programs");
    const response = await rpc("getMultipleAccounts", [[...programs, ...dataAddresses].map(String),
      { ...finalized, minContextSlot: previousSlot, encoding: "base64", dataSlice: { offset: 0, length: 45 } }], 1);
    assert(Number.isSafeInteger(response.context.slot) && response.context.slot >= previousSlot, "stale-compatibility-context");
    previousSlot = response.context.slot;
    const results = [];
    let downloaded = false;
    for (const [i, program] of programs.entries()) {
      const executable = info(response.value[i]), data = info(response.value[i + programs.length]), address = dataAddresses[i];
      assert(executable?.owner.equals(loader) && executable.executable && executable.data.length === 36 &&
        executable.data.readUInt32LE(0) === 2 && executable.data.subarray(4).equals(address.toBuffer()), "wrong-source-program");
      assert(data?.owner.equals(loader) && !data.executable && data.data.length === 45 &&
        data.data.readUInt32LE(0) === 3 && data.data[12] <= 1, "wrong-source-programdata");
      const slot = Number(data.data.readBigUInt64LE(4));
      assert(Number.isSafeInteger(slot) && slot <= previousSlot, "invalid-deployment-slot");
      const authority = data.data[12] === 1 ? new PublicKey(data.data.subarray(13, 45)).toBase58() : null;
      const pin = pins?.[program.toBase58()];
      const identity = { program: program.toBase58(), programData: address.toBase58(), slot, authority, idl: capturePrograms ? null : IDL_REVISION };
      const old = verified.get(program.toBase58());
      if (!capture) assert(pin && pin.slot === slot && pin.authority === authority && pin.programData === identity.programData &&
        pin.idl === (capturePrograms ? null : IDL_REVISION) && /^[a-f0-9]{64}$/.test(pin.payloadSha), "unapproved-program-revision");
      let payloadSha = old?.payloadSha;
      if (capture || !payloadSha) {
        downloaded = true;
        const hash = createHash("sha256");
        let offset = 0;
        let size = data.space;
        if (size !== undefined) assert(Number.isSafeInteger(size) && size > 49 && size <= maxProgramData, "source-elf-size");
        for (;;) {
          const length = Math.min(programChunk, maxProgramData - offset + 1);
          const part = await rpc("getAccountInfo", [address.toBase58(), {
            ...finalized, minContextSlot: previousSlot, encoding: "base64", dataSlice: { offset, length },
          }], 1);
          const bytes = info(part.value);
          assert(Number.isSafeInteger(part.context.slot) && part.context.slot >= previousSlot &&
            bytes?.owner.equals(loader) && !bytes.executable && bytes.data.length <= length &&
            offset + bytes.data.length <= maxProgramData, "source-elf-changed");
          previousSlot = part.context.slot;
          if (bytes.space !== undefined) {
            assert(Number.isSafeInteger(bytes.space) && bytes.space > 49 && bytes.space <= maxProgramData &&
              (size === undefined || bytes.space === size), "source-elf-size");
            size = bytes.space;
          }
          if (size !== undefined) assert(bytes.data.length === Math.max(0, Math.min(length, size - offset)), "source-elf-size");
          if (offset === 0) {
            assert(bytes.data.length > 49 && bytes.data.subarray(0, 45).equals(data.data) &&
              bytes.data.subarray(45, 49).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])), "source-elf-changed");
          }
          hash.update(offset === 0 ? bytes.data.subarray(45) : bytes.data);
          offset += bytes.data.length;
          if (bytes.data.length < length || offset === size) break;
        }
        payloadSha = hash.digest("hex");
      }
      if (!capture) assert(payloadSha === pin.payloadSha, "source-elf-mismatch");
      const result = { ...identity, payloadSha };
      results.push(result);
    }
    if (downloaded) {
      // Both programs must still have the exact original finalized headers
      // after every slice. Do not cache or publish a mixed revision.
      const end = await rpc("getMultipleAccounts", [[...programs, ...dataAddresses].map(String),
        { ...finalized, minContextSlot: previousSlot, encoding: "base64", dataSlice: { offset: 0, length: 45 } }], 1);
      assert(Number.isSafeInteger(end.context.slot) && end.context.slot >= previousSlot &&
        end.value.length === response.value.length && end.value.every((raw, i) => {
          const before = info(response.value[i]), after = info(raw);
          return before && after && before.owner.equals(after.owner) && before.executable === after.executable &&
            before.data.equals(after.data) && before.space === after.space;
        }), "source-elf-changed");
      previousSlot = end.context.slot;
    }
    if (!capture) for (const revision of results) verified.set(revision.program, revision);
    return { context: previousSlot, checkedAt: clock(), revisions: results };
  };
  return { check: () => checking ??= source().finally(() => { checking = undefined; }), fingerprint: () => source(true) };
}

export function sourceEngine(rpc, store, guard, changed = () => {}, {
  oldestLookup = process.env.DARDO_ARCHIVAL_LOOKUP === "1", partialCandidate = false, partialBackfillMints = [],
} = {}) {
  const blockOrder = new Map();
  const resolving = new Map();
  const receipts = new Map();
  let discoveryAddress;
  let health = null, retryAt = 0;
  async function verify(force = false) {
    if (!force && health && Date.now() - health.checkedAt < 5000) return health;
    try {
      const checked=await guard.check();
      if(partialCandidate) assert(checked.revisions[1].slot===477469907 && checked.revisions[1].payloadSha==="f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e","candidate-revision-required");
      return health=checked;
    }
    catch (error) { health = null; throw error; }
  }
  function tx(signature, priority) {
    if (receipts.has(signature)) return receipts.get(signature);
    // Successful finalized receipts can be reused across pool and migration consumers.
    // Evict pending and failed requests safely without caching RPC misses.
    if (receipts.size >= 128) receipts.delete(receipts.keys().next().value);
    const request = rpc("getTransaction", [signature, { ...finalized, encoding: "json", maxSupportedTransactionVersion: 1 }], priority)
      .then(result => {
        if (!result && receipts.get(signature) === request) receipts.delete(signature);
        return result;
      }, error => {
        if (receipts.get(signature) === request) receipts.delete(signature);
        throw error;
      });
    receipts.set(signature, request);
    return request;
  }
  const history = (address, cursor, floor, priority) => rpc("getSignaturesForAddress",
    [address, { ...finalized, minContextSlot: floor, before: cursor ?? undefined, limit: historyPage }], priority);
  const receipt = async (row, priority = 2) => {
    assert(signaturePattern.test(row.signature), "invalid-receipt-signature");
    const item = await tx(row.signature, priority);
    assert(item?.slot === row.slot, "missing-finalized-receipt");
    return item;
  };
  const proofFrom = async signature => migrationProof(await tx(signature, 3), signature);
  async function reserves(market, checked, includeMetadata = false) {
    const base = new PublicKey(market.mint);
    let expected = canonicalPool(base, market.tokenProgram ? new PublicKey(market.tokenProgram) : TOKEN);
    const keys = [expected.pool, expected.base, WSOL, expected.baseVault, expected.quoteVault, expected.global];
    if (includeMetadata) keys.push(metadataAddress(market.mint), canonicalPool(base, TOKEN_2022).baseVault);
    const floor = Math.max(checked.context, market.slot);
    const snapshot = await rpc("getMultipleAccounts", [keys.map(String),
      { ...finalized, minContextSlot: floor, encoding: "base64" }], includeMetadata ? 3 : 2);
    assert(snapshot.context.slot >= floor, "pool-predates-migration");
    const values = snapshot.value.map(info);
    if (includeMetadata && values[1]?.owner.equals(TOKEN_2022)) {
      expected = canonicalPool(base, TOKEN_2022);
      values[3] = values[7];
    }
    if (includeMetadata && values[1] && ![TOKEN, TOKEN_2022].some(program => values[1].owner.equals(program)))
      throw new UnsupportedDiscoveryCandidate("unsupported-mint-program");
    let snapshotValues;
    try {
      const revision = checked.revisions[1];
      const observationReviewed = revision.program === String(AMM) && revision.idl === IDL_REVISION &&
        ((revision.slot === 471854493 &&
        revision.payloadSha === "c75b6c042e6111965915ebafaba02fd4b241ff508326f6d7c83873910bba1722") ||
        (partialCandidate && revision.slot === 477469907 &&
        revision.payloadSha === "f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"));
      snapshotValues = observationReviewed ? decodeObservationSnapshot(expected, values) : decodeSnapshot(expected, values);
    }
    catch (error) {
      if (includeMetadata && (unsupportedLayouts.has(error.message) || /^unsupported-token-2022-(mint|vault)-extension-\d+$/.test(error.message)))
        throw new UnsupportedDiscoveryCandidate(error.message);
      throw error;
    }
    const { decimals, mark, depth, base: reserve, sol, embeddedMetadata } = snapshotValues;
    assert(includeMetadata || decimals === market.decimals, "market-decimals-changed");
    return { ...market, ...(includeMetadata ? {metadataUri:null,...tokenMetadata(values[6], market.mint, embeddedMetadata)} : {}), decimals,
      supply: String(values[1].data.readBigUInt64LE(36)), mintAuthorityRevoked:values[1].data.readUInt32LE(0)===0, tokenProgram: String(expected.baseProgram), poolMode: snapshotValues.poolMode ?? "standard-observation",
      reference: { price: String(mark), depth: String(depth), base: String(reserve), quote: String(sol), slot: snapshot.context.slot, observedAt: Date.now() } };
  }

  async function register(proof, checked) {
    store.saveProof(proof);
    const existing = store.market(proof.mint);
    if (existing) return { market: existing };
    const revision = checked.revisions.map(row => row.payloadSha ?? row.slot).join(":");
    const quarantined = store.quarantineReason(proof.mint, revision);
    if (quarantined) return { quarantined };
    try {
      const market = await reserves(proof, checked, true);
      store.register(market);
      changed(proof.mint);
      return { market };
    } catch (error) {
      if (!(error instanceof UnsupportedDiscoveryCandidate)) throw error;
      store.quarantine(proof.mint, revision, error.message);
      return { quarantined: error.message };
    }
  }

  async function resolve(mint, { referenceSeed = true } = {}) {
    const existing = store.market(mint);
    if (existing) return existing;
    if (resolving.has(mint)) return resolving.get(mint);
    assert(resolving.size < 4 && retryAt <= Date.now(), "discovery-busy");
    const task = (async () => {
      const checked = await verify();
      const expected = canonicalPool(new PublicKey(mint));
      const saved = store.proof(mint);
      if (saved) return (await register(saved, checked)).market ?? null;
      const seed = referenceSeed && known.get(mint);
      if (seed) {
        const proofs = await proofFrom(seed);
        const match = proofs.find(proof => proof.mint === mint && proof.pool === String(expected.pool));
        assert(match, "missing-reference-migration");
        return (await register(match, checked)).market ?? null;
      }
      // The mint-specific authority can have a long history (as TROLL does).
      // Optional metered archival lookup starts at the beginning of the canonical
      // pool's own history; every candidate still needs a finalized native proof.
      if (oldestLookup) {
        const archiveKey = `lookup-archive:${mint}`;
        const prior = store.get(archiveKey);
        if (!prior?.retryAfter || prior.retryAfter <= Date.now()) {
          const paginationToken = prior?.paginationToken;
          const result = await rpc("getTransactionsForAddress", [String(expected.pool), {
            ...finalized, transactionDetails: "signatures", sortOrder: "asc", limit: historyPage,
            filters: { status: "succeeded", tokenAccounts: "none", slot: { lte: checked.context } },
            ...(paginationToken ? { paginationToken } : {}),
          }], 3);
          const rows = result?.data, next = result?.paginationToken;
          assert(Array.isArray(rows) && rows.length <= historyPage &&
            rows.every((row, i) => signaturePattern.test(row.signature) && Number.isSafeInteger(row.slot) &&
              row.slot > 0 && row.slot <= checked.context && (!i || rows[i - 1].slot <= row.slot)) &&
            new Set(rows.map(row => row.signature)).size === rows.length &&
            (next == null || (typeof next === "string" && /^\d+:\d+$/.test(next) && next !== paginationToken)),
          "invalid-archival-history");
          for (const row of rows) {
            if (row.err) continue;
            const proof = migrationProof(await receipt(row, 3), row.signature)
              .find(item => item.mint === mint && item.pool === String(expected.pool));
            if (proof) return (await register(proof, checked)).market ?? null;
          }
          store.set(archiveKey, next ? { paginationToken: next, retryAfter: Date.now() + 60_000 } :
            { retryAfter: Date.now() + 600_000 });
          if (next) return null;
        } else return null;
      }
      // Standard RPC fallback when archival lookup is disabled or exhausted.
      // Persist progress for unusually long histories across lookups/restarts.
      const key = `lookup:${mint}`;
      let cursor = store.get(key)?.before;
      for (let pageIndex = 0; pageIndex < 2; pageIndex++) {
        const rows = await history(String(expected.creator), cursor, checked.context, 3);
        validateRows(rows, cursor);
        for (const row of rows) {
          if (row.err) continue;
          const result = migrationProof(await receipt(row, 3), row.signature).find(proof => proof.mint === mint);
          if (result) return (await register(result, checked)).market ?? null;
        }
        if (rows.length < historyPage) {
          // A future graduation must be visible to a subsequent lookup.
          store.set(key, null);
          return null;
        }
        cursor = rows.at(-1).signature;
        store.set(key, { before: cursor });
      }
      return null;
    })().catch(error => {
      retryAt = Date.now() + 4000;
      throw error;
    }).finally(() => resolving.delete(mint));
    resolving.set(mint, task);
    return task;
  }

  async function getOrder(slot, signature, priority = 2) {
    let row = blockOrder.get(slot);
    if (!row) {
      const block = await rpc("getBlock", [slot, { ...finalized, maxSupportedTransactionVersion: 1, transactionDetails: "signatures", rewards: false }], priority);
      assert(Array.isArray(block?.signatures) && block.signatures.length <= 25000 &&
        block.signatures.every(sig => signaturePattern.test(sig)) && new Set(block.signatures).size === block.signatures.length,
        "missing-block-order");
      row = new Map(block.signatures.map((sig, offset) => [sig, offset]));
      if (blockOrder.size >= 32) blockOrder.delete(blockOrder.keys().next().value);
      blockOrder.set(slot, row);
    }
    const index = row.get(signature);
    assert(index !== undefined, "receipt-not-in-finalized-block");
    return index;
  }

  async function verifiedSwaps(observation, signature, market, checked, priority = 2) {
    const revision = checked.revisions[1];
    assert(observation.slot >= revision.slot, "historical-program-revision-unverified");
    try {
      const events = decodeSwaps(observation, signature, market, 0, revision, {virtualObservation:partialCandidate,historicalObservation:partialCandidate});
      assert(partialCandidate ? events.every(event=>event.historicalObservation&&event.observationOnly&&["spl-cpi","spl-cpi-burn"].includes(event.amountProof)) : !events.some(event=>event.candidateRevision), "candidate-receipt-review-required");
      if (!events.length) return { order: null, events };
      const order = await getOrder(observation.slot, signature, priority);
      return { order, events: events.map(event => ({ ...event, order })) };
    } catch (error) {
      error.receiptSignature = signature;
      error.receiptSlot = observation.slot;
      throw error;
    }
  }

  function validateRows(rows, before) {
    assert(Array.isArray(rows) && rows.length <= historyPage &&
      rows.every((row, i) => signaturePattern.test(row.signature) && row.signature !== before &&
        Number.isSafeInteger(row.slot) && row.slot > 0 && (!i || rows[i - 1].slot >= row.slot)) &&
      new Set(rows.map(row => row.signature)).size === rows.length, "invalid-history");
  }

  async function page(address, key, checked, consume) {
    const old = store.get(key) ?? {};
    const priority = key.startsWith("sync:") ? 2 : 3;
    let watermark = old.flight?.watermark ?? await rpc("getSlot", [finalized], priority);
    assert(Number.isSafeInteger(watermark) && (old.flight || watermark >= checked.context), "invalid-finalized-watermark");
    const rows = await history(address, old.flight?.before, Math.max(watermark, checked.context), priority);
    validateRows(rows, old.flight?.before);
    if (!old.flight && rows.length) watermark = Math.max(watermark, rows[0].slot);
    const anchor = rows.findIndex(row => row.signature === old.head);
    const unseen = anchor < 0 ? rows : rows.slice(0, anchor);
    const oldest = unseen.at(-1);
    const first = old.flight?.head ?? rows[0]?.signature ?? old.head ?? null;
    const caughtUp = anchor >= 0 || (!old.head && !old.flight) || (!old.head && rows.length < historyPage);
    const exhausted = !caughtUp && rows.length < historyPage;
    if (exhausted) throw new Error("history-anchor-unavailable");
    const clock = caughtUp ? await rpc("getBlockTime", [watermark], priority) : null;
    if (caughtUp) assert(Number.isSafeInteger(clock) && clock > 0, "unavailable-block-time");
    const next = caughtUp ? { head: first, watermark } :
      { ...old, flight: { before: oldest.signature, head: first, watermark } };
    const events = await consume(unseen);
    return { next, caughtUp, oldest, clock, events };
  }

  async function sync(mint) {
    const item = store.market(mint);
    assert(item, "unknown-market");
    const key = `sync:${mint}`;
    try {
      const checked = await verify();
      const historyFloorSlot = Math.max(item.slot, checked.revisions[1].slot);
      let oldestCovered, skipped=0;const auditRows=[];
      const result = await page(item.pool, key, checked, async rows => {
        const output = [];
        // Parallel receipt reads are restricted to the stopped-runtime native
        // maintenance mint scope. Decode and block-order proof remain serial.
        const eligible = rows.filter(row => row.slot >= historyFloorSlot);
        const width = partialCandidate && partialBackfillMints.includes(mint) ? 4 : 1;
        for await (const [row, observation] of receiptPrefetch(eligible, row => receipt(row), width)) {
          oldestCovered = row;
          if (row.err){auditRows.push({signature:row.signature,slot:row.slot,time:row.blockTime,state:"failed-tx"});continue;}
          try { const events=(await verifiedSwaps(observation,row.signature,item,checked)).events;output.push(...events);auditRows.push({signature:row.signature,slot:row.slot,time:row.blockTime,state:events.length?"indexed":"non-swap"}); }
          catch(error){
            if(!partialCandidate || !/^(unsupported-|unreviewed-|ambiguous-|unmatched-|short-|missing-swap-|swap-|boost-|historical-swap-|historical-amount-proof|zero-swap)/.test(error.message))throw error;
            skipped++;auditRows.push({signature:row.signature,slot:row.slot,time:row.blockTime,state:"excluded",reason:error.message});
            console.log(JSON.stringify({kind:"PARTIAL_RECEIPT_EXCLUDED",mint,signature:row.signature,slot:row.slot,reason:error.message,feeMode:error.feeMode}));
          }
        }
        return output;
      });
      const refreshed = result.caughtUp ? await reserves(item, checked, !Object.hasOwn(item,"metadataUri")) : null;
      await verify(true);
      const prior = store.get(`coverage:${mint}`);
      const since = prior?.since ?? (Number.isSafeInteger(oldestCovered?.blockTime)
        ? oldestCovered.blockTime + 1
        : item.slot >= checked.revisions[1].slot ? item.time : result.clock);
      const historical = !prior && result.oldest ? {
        before: result.oldest.signature, done: result.oldest.slot < historyFloorSlot,
      } : null;
      store.apply(mint, result.events, { since, historyFloorSlot, through: result.clock ?? prior?.through ?? null,
        gap: partialCandidate || !result.caughtUp, verifiedAt: result.caughtUp ? Date.now() : prior?.verifiedAt ?? null,
        ...(partialCandidate && {partialCandidate:true,excluded:(prior?.excluded??0)+skipped}) }, result.next, refreshed, historical,partialCandidate?{rows:auditRows}:null);
      if (refreshed || result.events.length || !prior || prior.gap !== !result.caughtUp) changed(mint);
      return { events: result.events.length, caughtUp: result.caughtUp, ...(partialCandidate && {partialCandidate:true,skipped}) };
    } catch (error) {
      const prior = store.get(`coverage:${mint}`);
      if (prior) store.set(`coverage:${mint}`, { ...prior, verifiedAt: null, gap: true });
      changed(mint);
      throw error;
    }
  }

  // Independent resumable sweep of the reviewed historical revision, starting
  // from the current finalized head. Duplicate swaps are idempotent. Never
  // advance the live sync cursor or promote a partial chart into oracle proof.
  async function auditHistory(mint){
    assert(partialCandidate&&mint===TROLL,"partial-history-scope");
    const item=store.market(mint),coverage=store.get(`coverage:${mint}`),sync=store.get(`sync:${mint}`);
    if(!item||!coverage?.verifiedAt||!sync?.head||sync.flight)return null;
    const checked=await verify(),floor=item.slot;
    // Keep v2 receipts and candles; start an independent complete-range cursor.
    // Historical program bytes are not claimed to match the current ELF.
    const key=`partial-audit-v3:${mint}`;
    const old=store.get(key)??{before:null,pages:0,done:false,floor,head:sync.head,headSeen:false,migrationSeen:false};
    assert(old.floor===floor,"historical-audit-migration-changed");
    if(old.done)return null;
    const rows=await history(item.pool,old.before,checked.context,4);validateRows(rows,old.before);
    const eligible=rows.filter(r=>r.slot>=floor),events=[],auditRows=[];
    for(const row of eligible){
      const audit={signature:row.signature,slot:row.slot,time:row.blockTime};
      if(row.err){auditRows.push({...audit,state:"failed-tx"});continue;}
      const observation=await receipt(row,4);
      try{
        const decoded=decodeSwaps(observation,row.signature,item,0,checked.revisions[1],{virtualObservation:true,historicalObservation:true});
        assert(decoded.every(x=>x.historicalObservation&&x.observationOnly&&["spl-cpi","spl-cpi-burn"].includes(x.amountProof)),"historical-amount-proof-required");
        if(decoded.length){
          const order=await getOrder(observation.slot,row.signature,4);
          events.push(...decoded.map(x=>({...x,order})));
        }
        auditRows.push({...audit,state:decoded.length?"indexed":"non-swap"});
      }catch(error){
        // Only known parser/receipt-layout rejections are recorded as gaps;
        // transient RPC or unknown runtime failures must not advance the cursor.
        if(!/^(unsupported-|unreviewed-|ambiguous-|unmatched-|short-|missing-swap-|swap-|boost-|historical-swap-|historical-amount-proof|zero-swap)/.test(error.message))throw error;
        auditRows.push({...audit,state:"excluded",reason:error.message});
        console.log(JSON.stringify({kind:"PARTIAL_HISTORY_EXCLUDED",mint,signature:row.signature,slot:row.slot,reason:error.message,feeMode:error.feeMode}));
      }
    }
    await verify(true);
    const headSeen=old.headSeen||rows.some(r=>r.signature===old.head);
    const migrationSeen=old.migrationSeen||rows.some(r=>r.signature===item.signature&&r.slot===floor&&!r.err);
    const done=rows.length<historyPage||eligible.length!==rows.length;
    assert(!done||headSeen,"historical-audit-head-unavailable");
    const oldest=eligible.at(-1),since=Number.isSafeInteger(oldest?.blockTime)?Math.min(coverage.since??oldest.blockTime,oldest.blockTime+1):coverage.since;
    const checkpoint={...old,headSeen,migrationSeen,pages:old.pages+1,before:rows.at(-1)?.signature??old.before,done,endReason:done?(migrationSeen?"migration-reached":"rpc-history-exhausted-before-migration"):null,oldestSlot:oldest?.slot??old.oldestSlot??null,oldestTime:oldest?.blockTime??old.oldestTime??null};
    store.apply(mint,events,{...coverage,since,gap:true,partialCandidate:true},sync,null,null,{rows:auditRows,checkpoint,key});
    changed(mint);
    const audit=store.receiptAudit(mint),complete=done&&headSeen&&migrationSeen&&!audit.excluded.length;
    return {...checkpoint,events:events.length,scanned:eligible.length,audit,receiptCoverageComplete:complete,executionAuthorized:false};
  }

  async function backfill(mint) {
    // Legacy audit remains TROLL-only. Offline maintenance may backfill only
    // explicitly selected existing markets, within the reviewed ELF revision.
    const scoped=partialCandidate&&partialBackfillMints.includes(mint);
    if(partialCandidate&&!scoped&&(process.env.DARDO_PARTIAL_HISTORY!=="1"||mint!==TROLL))return;
    const item = store.market(mint);
    const progress = store.get(`backfill:${mint}`);
    const coverage = store.get(`coverage:${mint}`);
    if (!item || !progress?.before || progress.done || !coverage || (partialCandidate ? !coverage.partialCandidate||!coverage.verifiedAt||store.get(`sync:${mint}`)?.flight : coverage.gap)) return;
    const checked = await verify();
    const rows = await history(item.pool, progress.before, checked.context, 4);
    validateRows(rows, progress.before);
    const eligible = rows.filter(row => row.slot >= checked.revisions[1].slot && row.slot >= item.slot);
    const events = [],auditRows=[];let skipped=0;
    for await (const [row, observation] of receiptPrefetch(eligible, row => receipt(row,4), scoped ? 4 : 1)) {
      const audit={signature:row.signature,slot:row.slot,time:row.blockTime};
      if (row.err) {if(scoped)auditRows.push({...audit,state:"failed-tx"});continue;}
      try{const decoded=(await verifiedSwaps(observation,row.signature,item,checked,4)).events;events.push(...decoded);if(scoped)auditRows.push({...audit,state:decoded.length?"indexed":"non-swap"});}
      catch(error){
        if(!partialCandidate||!["unsupported-swap-fee-mode","unsupported-event-layout","unsupported-boost-revision","unreviewed-pool-instruction","unsupported-hop-layout"].includes(error.message))throw error;
        skipped++;if(scoped)auditRows.push({...audit,state:"excluded",reason:error.message});console.log(JSON.stringify({kind:"PARTIAL_HISTORY_EXCLUDED",mint,signature:row.signature,slot:row.slot,reason:error.message}));
      }
    }
    await verify(true);
    const oldest = eligible.at(-1);
    const finished = rows.length < historyPage || eligible.length !== rows.length;
    const since = Number.isSafeInteger(oldest?.blockTime) ? Math.min(coverage.since, oldest.blockTime + 1) : coverage.since;
    const next = rows.at(-1)?.signature ?? progress.before;
    store.apply(mint, events, { ...coverage, since, ...(partialCandidate&&{gap:true,partialCandidate:true,excluded:(coverage.excluded??0)+skipped}) }, store.get(`sync:${mint}`), null, { before: next, done: finished },scoped?{rows:auditRows}:null);
    changed(mint);
    return { before: progress.before, next, rows: rows.length, eligible: eligible.length, events: events.length, finished, ...(partialCandidate&&{partialCandidate:true,skipped}) };
  }

  async function migrationAddress(checked) {
    if (discoveryAddress?.context === checked.context) return discoveryAddress.address;
    const read = await rpc("getAccountInfo", [global.toBase58(), { ...finalized, minContextSlot: checked.context,
      encoding: "base64", dataSlice: { offset: 0, length: 145 } }], 3);
    const data = info(read.value);
    assert(data?.owner.equals(PUMP) && !data.executable && data.data.length === 145 &&
      data.data.subarray(0, 8).equals(Buffer.from([167,232,232,177,200,108,114,127])), "unknown-pump-global");
    const address = new PublicKey(data.data.subarray(113, 145)).toBase58();
    discoveryAddress = { context: checked.context, address };
    return address;
  }

  async function discover({ historical = false } = {}) {
    const checked = await verify();
    const address = await migrationAddress(checked);
    const key = `migrations:${address}`;
    const historyKey = `migration-history:${address}`;
    const quarantined = [], markets = [], proofs = [];
    async function consume(rows) {
      for (const row of rows) {
        if (row.err) continue;
        for (const proof of migrationProof(await receipt(row, 3), row.signature)) {
          proofs.push(proof);
          const result = await register(proof, checked);
          if (result.market) markets.push(result.market.mint);
          if (result.quarantined) quarantined.push({ mint: proof.mint, reason: result.quarantined });
        }
      }
      return [];
    }
    if (historical) {
      const progress = store.get(historyKey);
      if (!progress || progress.done) return { historical, cursor: progress?.before ?? null, done: Boolean(progress?.done), markets, proofs, quarantined };
      const rows = await history(address, progress.before, checked.context, 4);
      validateRows(rows, progress.before);
      await consume(rows);
      const before = rows.at(-1)?.signature ?? progress.before;
      const done = rows.length < historyPage;
      await verify(true);
      store.set(historyKey, { before, done });
      return { historical, cursor: before, done, markets, proofs, quarantined };
    }
    let progress = store.get(historyKey);
    const previousHead = store.get(key)?.head;
    const result = await page(address, key, checked, consume);
    await verify(true);
    if (!progress && result.oldest && result.caughtUp) {
      // A pre-existing live cursor has no saved lower boundary. Bootstrap
      // historical pagination from its persisted head; duplicates are idempotent.
      progress = { before: previousHead ?? result.oldest.signature, done: false };
      store.set(historyKey, progress);
    } else if (!progress && previousHead) {
      store.set(historyKey, { before: previousHead, done: false });
    }
    store.set(key, result.next);
    return { caughtUp: result.caughtUp, cursor: result.next.head, markets, proofs, quarantined };
  }
  // Reconcile only explicitly excluded argument layouts, preserving the
  // live and migration cursors. A failed proof leaves its original exclusion.
  async function replayHistoricalArguments(mint, mode="arguments", batchSize=8) {
    assert(Number.isInteger(batchSize)&&batchSize>=1&&batchSize<=8,"historical-replay-limit");
    assert(mode==="arguments"||mode==="amount"||mode==="amount-batch","historical-replay-mode");
    assert(partialCandidate && mint === TROLL, "partial-history-scope");
    const item = store.market(mint), coverage = store.get(`coverage:${mint}`), sync = store.get(`sync:${mint}`);
    assert(item && coverage?.partialCandidate && sync?.head, "historical-replay-unavailable");
    const checked = await verify();
    const rows = mode==="amount-batch"?store.excludedAmountBatch(mint,batchSize):store.receiptAudit(mint).excluded.filter(row=>mode==="arguments"?row.reason==="unsupported-swap-arguments":
      row.reason==="swap-cpi-amount-mismatch"&&row.slot===477611622&&row.signature==="2PBa54BS5LMr6WpgWd7uRKU14onRfXAN7zrE5ESoofTERJjSR4BF4YiVUu9m1uNxrmWUrtuyi4MXoc5ga1V3QzFU").slice(0,12);
    const results = [];
    for (const row of rows) {
      const observation = await receipt(row,4);
      assert(observation.meta?.err === null && observation.transaction?.signatures?.[0] === row.signature &&
        observation.blockTime === row.time, "historical-replay-receipt-identity");
      let decoded;
      try {
        decoded = decodeSwaps(observation,row.signature,item,0,checked.revisions[1],{virtualObservation:true,historicalObservation:true});
        assert(decoded.length && decoded.every(x=>x.historicalObservation&&x.observationOnly&&["spl-cpi","spl-cpi-burn"].includes(x.amountProof)), "historical-amount-proof-required");
      } catch (error) {
        if(!/^(unsupported-|unreviewed-|ambiguous-|unmatched-|short-|missing-swap-|swap-|boost-|historical-swap-|historical-amount-proof|zero-swap)/.test(error.message)) throw error;
        if(mode==="amount-batch")store.set("h53h-amount-v2:"+row.signature,true);
        results.push({signature:row.signature,slot:row.slot,state:"excluded",reason:error.message});
        continue;
      }
      const order = await getOrder(observation.slot,row.signature,4);
      await verify(true);
      const events = decoded.map(x=>({...x,order}));
      store.apply(mint,events,coverage,sync,null,null,{rows:[{...row,state:"indexed",reason:null}]});
      changed(mint);
      results.push({signature:row.signature,slot:row.slot,state:"indexed",events:events.length});
    }
    return {results,audit:store.receiptAudit(mint),executionAuthorized:false};
  }
  async function refreshReference(mint){
    const item=store.market(mint);
    if(!item)return null;
    const checked=await verify();
    const refreshed=await reserves(item,checked,!Object.hasOwn(item,"metadataUri"));
    await verify(true);
    store.register(refreshed);changed(mint);return refreshed;
  }
  return { resolve, sync, backfill, auditHistory, replayHistoricalArguments, discover, verify, refreshReference,
    async inspectSwapReceipt(row, market) {
      const checked = await verify();
      const observation = await receipt(row);
      const result = await verifiedSwaps(observation, row.signature, market, checked);
      return { ...result, observation };
    },
    healthy: () => Boolean(health && Date.now() - health.checkedAt < 15_000) };
}
