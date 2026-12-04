import assert from "node:assert/strict";
import { test } from "node:test";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { dardoInstructions } from "../../packages/sdk/instructions.ts";
import { MARKET, DEVNET_GENESIS } from "../../apps/web/app/r07/live/devnet.ts";
import { withReviewedBudget } from "../../apps/web/app/r07/live/reviewed-wire.ts";
import { createGateway } from "../../apps/web/app/api/terminal/gateway.ts";
import { validatePacket } from "../../apps/web/app/api/terminal/packet.ts";
import { diagnostics } from "../../apps/web/app/api/terminal/diagnostics.ts";
import { boundedJson, budgetCounter, heliusTransport, isPrivateRequest, privateRpcConfig } from "../../apps/web/app/api/terminal/upstream.ts";

test("RPC configuration requires an explicit private deployment and uses only the designated Developer key", () => {
  assert.equal(privateRpcConfig({ HELIUS_API_KEY: "developer-fixture" }), null);
  assert.equal(privateRpcConfig({ DARDO_PRIVATE_RPC: "1", HELIUS_FREE_API: "free-fixture" }), null);
  assert.equal(privateRpcConfig({ DARDO_PRIVATE_RPC: "1", HELIUS_API_KEY: "developer-fixture", VERCEL: "1" }), null);
  const config = privateRpcConfig({
    DARDO_PRIVATE_RPC: "1", HELIUS_API_KEY: "developer-fixture", HELIUS_FREE_API: "free-fixture",
    DEVNET_RPC_URL: "https://untrusted.invalid", CODESPACES: "true", CODESPACE_NAME: "dar-test",
    GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: "app.github.dev",
  });
  assert.equal(config.endpoint.origin, "https://devnet.helius-rpc.com");
  assert.equal(config.endpoint.searchParams.get("api-key"), "developer-fixture");
  assert.equal(config.codespace, "https://dar-test-3000.app.github.dev");
  const origin = config.codespace;
  function request(overrides) {
    return new Request("http://127.0.0.1:3000/api/terminal", { method: "POST", headers: {
      host: "dar-test-3000.app.github.dev", origin, "sec-fetch-site": "same-origin", ...overrides,
    } });
  }
  assert.equal(isPrivateRequest(request({}), origin), true);
  assert.equal(isPrivateRequest(request({ origin: "https://evil.invalid" }), origin), false);
  assert.equal(isPrivateRequest(request({ host: "anonymous.example" }), origin), false);
  assert.equal(isPrivateRequest(request({ "sec-fetch-site": "cross-site" }), origin), false);
});

test("private diagnostics bound events, redact untrusted input, rate limit hints and require an independent read token", () => {
  let now = 1000, enabled = false;
  const diag = diagnostics(() => now, () => enabled);
  const token = "test_local_diagnostic_token_with_32_chars";
  const hint = { stage: "signed-owner", reason: "rpc-unavailable", elapsedMs: 21 };
  assert.equal(diag.allowPost(), false);
  assert.equal(diag.allowRead(token, `Bearer ${token}`), false);
  enabled = true;
  assert.equal(diag.allowRead(token, `Bearer ${"X".repeat(token.length)}`), false);
  assert.equal(diag.allowRead(token, `Bearer ${token}`), true);
  assert.equal(diag.allowRead(token, `Bearer ${token}`), false);
  assert.equal(diag.accept({ ...hint, wire: "signed-packet" }), false);
  assert.equal(diag.accept({ ...hint, reason: "https://credential.example" }), false);
  assert.equal(diag.accept({ ...hint, elapsedMs: 60001 }), false);
  for (let index = 0; index < 24; index++) assert.equal(diag.allowPost(), true);
  assert.equal(diag.allowPost(), false);
  for (let index = 0; index < 200; index++) diag.record("getSlot", "upstream-secret-text", 12);
  diag.record("untrusted-operation", "ok", 11);
  assert.equal(diag.accept(hint), true);
  const events = diag.read();
  assert.equal(events.length, 160);
  assert.deepEqual(new Set(events.slice(0, -1).map(event => event.reason)), new Set(["unknown"]));
  assert.deepEqual(events.at(-1), { source: "client-unverified", ...hint, at: now });
  now += 900_000;
  assert.deepEqual(diag.read(), []);
  assert.equal(diag.allowPost(), true);
});

test("streaming payload bounds reject malformed JSON and bodies without a trusted length", async () => {
  await assert.rejects(boundedJson(new Response("no-json"), 64, AbortSignal.timeout(100)), SyntaxError);
  await assert.rejects(boundedJson(new Response("z".repeat(4097)), 4096, AbortSignal.timeout(100)), /payload_size/);
  assert.deepEqual(await boundedJson(Response.json({ id: 1 }), 64, AbortSignal.timeout(100)), { id: 1 });
});

test("process budget bounds bursts, weighted entries, program scans and submission rate", () => {
  let now = 0;
  const consume = budgetCounter(() => now);
  consume("sendTransaction");
  assert.throws(() => consume("sendTransaction"), /local_budget/);
  for (let n = 0; n < 3; n++) consume("getProgramAccounts");
  assert.throws(() => consume("getProgramAccounts"), /local_budget/);
  now = 2000;
  consume("sendTransaction");
  for (let n = 0; n < 9; n++) consume("getTransaction");
  assert.throws(() => consume("getTransaction"), /local_budget/);
  const burst = budgetCounter(() => now);
  for (let n = 0; n < 12; n++) burst("getSlot");
  assert.throws(() => burst("getSlot"), /local_budget/);
});

test("one genesis probe, bounded transient retries, preserved context and sanitized persistent errors", async () => {
  const calls = [];
  let slotAttempts = 0;
  const transport = heliusTransport(new URL("https://devnet.helius-rpc.com/?api-key=private-fixture"), async (_url, request) => {
    const { method, params, id } = JSON.parse(request.body);
    calls.push({ method, params });
    const response = result => Response.json({ jsonrpc: "2.0", id, result });
    if (method === "getGenesisHash") return response(DEVNET_GENESIS);
    if (method === "getSlot") {
      if (++slotAttempts === 1) return new Response("private-fixture", { status: 429 });
      if (slotAttempts === 2) return Response.json({ jsonrpc: "2.0", id, error: { code: -32016, message: "private-fixture" } });
      return response(123);
    }
    if (method === "getBlockHeight") return new Response("private-fixture", { status: 503 });
    return Response.json({ jsonrpc: "2.0", id, error: { code: -32002, message: "private-fixture" } });
  });
  const params = [{ commitment: "confirmed", minContextSlot: 120 }];
  const [slot, genesis] = await Promise.all([transport.call({ method: "getSlot", params }), transport.call({ method: "getGenesisHash" })]);
  assert.deepEqual(slot, { result: 123 });
  assert.equal(genesis.result, DEVNET_GENESIS);
  assert.equal(calls.filter(x => x.method === "getGenesisHash").length, 1);
  assert.deepEqual(calls.filter(x => x.method === "getSlot").map(x => x.params), [params, params, params]);
  await assert.rejects(transport.call({ method: "getBlockHeight" }), /^Error: unavailable$/);
  assert.equal(calls.filter(x => x.method === "getBlockHeight").length, 3);
  for (const method of ["simulateTransaction", "sendTransaction"]) {
    await assert.rejects(transport.call({ method }), /^Error: upstream_rpc$/);
    assert.equal(calls.filter(x => x.method === method).length, 1);
  }
});

test("wrong genesis blocks upstream work and an attempt timeout can recover", async () => {
  const wrongCalls = [];
  const wrong = heliusTransport(new URL("https://devnet.helius-rpc.com"), async (_url, request) => {
    const { id, method } = JSON.parse(request.body);
    wrongCalls.push(method);
    return Response.json({ jsonrpc: "2.0", id, result: "wrong" });
  });
  await assert.rejects(wrong.call({ method: "getSlot" }), /wrong_cluster/);
  assert.deepEqual(wrongCalls, ["getGenesisHash"]);

  let heights = 0;
  const timed = heliusTransport(new URL("https://devnet.helius-rpc.com"), async (_url, request) => {
    const { id, method } = JSON.parse(request.body);
    if (method === "getGenesisHash") return Response.json({ jsonrpc: "2.0", id, result: DEVNET_GENESIS });
    if (++heights === 1) await new Promise((resolve, reject) => {
      const keepAlive = setTimeout(resolve, 4000);
      request.signal.addEventListener("abort", () => {
        clearTimeout(keepAlive);
        reject(request.signal.reason);
      }, { once: true });
    });
    return Response.json({ jsonrpc: "2.0", id, result: 50 });
  });
  assert.deepEqual(await timed.call({ method: "getBlockHeight" }), { result: 50 });
  assert.equal(heights, 2);
});

test("gateway rejects unscoped reads, malformed packets and duplicate submission without forwarding", async () => {
  const calls = [];
  const connection = new Connection("http://127.0.0.1:1", { fetch: async (_url, request) => {
    const { id, method } = JSON.parse(request.body);
    assert.equal(method, "getFeeForMessage");
    return Response.json({ jsonrpc: "2.0", id, result: { context: { slot: 1 }, value: 5000 } });
  } });
  const sdk = dardoInstructions({ connection });
  const owner = Keypair.generate();
  const blockhash = Keypair.generate().publicKey.toBase58();
  const transaction = ix => withReviewedBudget(new Transaction({ feePayer: owner.publicKey, recentBlockhash: blockhash }).add(ix));
  const tx = transaction(await sdk.changeLp(MARKET, owner.publicKey, "deposit", 1n, 1n));
  tx.sign(owner);
  const { encodeSignature } = await import("../../packages/sdk/instructions.ts");
  const gateway = createGateway({ connection: () => connection, call: async body => {
    calls.push(body);
    return { result: body.method === "sendTransaction" ? encodeSignature(tx.signature) : null };
  } });
  const call = (method, params) => gateway({ jsonrpc: "2.0", id: 12, method, params });
  const wire = tx.serialize().toString("base64");
  const options = { encoding: "base64", maxRetries: 2, preflightCommitment: "confirmed", minContextSlot: 1 };
  await assert.rejects(gateway([]), /invalid_parameters/);
  await assert.rejects(call("getProgramAccounts", [MARKET.toBase58()]), /method_not_allowed/);
  await assert.rejects(call("getLatestBlockhash", [{ commitment: "processed" }]), /invalid_parameters/);
  await assert.rejects(call("getMultipleAccounts", [[MARKET.toBase58()], { commitment: "confirmed", encoding: "base64" }]), /invalid_parameters/);
  await assert.rejects(call("sendTransaction", [wire, { ...options, skipPreflight: true }]), /invalid_parameters/);
  await assert.rejects(call("sendTransaction", ["bad", options]), /invalid_parameters/);
  const transfer = transaction(SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: PublicKey.default, lamports: 1 }));
  transfer.sign(owner);
  await assert.rejects(call("sendTransaction", [transfer.serialize().toString("base64"), options]), /invalid_parameters/);
  const wrongMarket = transaction(await sdk.changeLp(Keypair.generate().publicKey, owner.publicKey, "deposit", 1n, 1n));
  wrongMarket.sign(owner);
  await assert.rejects(call("sendTransaction", [wrongMarket.serialize().toString("base64"), options]), /account keys|instruction/);
  const broken = tx.serialize();
  broken[1] ^= 1;
  await assert.rejects(call("sendTransaction", [broken.toString("base64"), options]), /invalid owner signature/);
  assert.deepEqual(calls, []);
  await call("sendTransaction", [wire, options]);
  await assert.rejects(call("sendTransaction", [wire, options]), /submission_already_attempted/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params[0], wire);
});

test("gateway keeps signed opening and closing intents and rejects a substituted oracle", async () => {
  const connection = new Connection("http://127.0.0.1:1");
  const owner = Keypair.generate();
  const sdk = dardoInstructions({ connection });
  const nonce = 2n;
  const reviewed = { sequence: 889n, expiresAtSlot: 529269503n };
  const canonical = [await sdk.open(MARKET, owner.publicKey, "long", 100_000_000n, 2, {
    ...reviewed, nonce, limitPrice: 1_000_000_000_000n, maxOpenFee: 120_000n,
  }, "live"), await sdk.close(MARKET, owner.publicKey, nonce, {
    ...reviewed, minPayout: 100_000_000n,
  }, "live")];
  const { marketAccounts } = await import("../../packages/sdk/instructions.ts");
  const { feed } = marketAccounts(MARKET, "live");
  const signedWire = ix => {
    const tx = withReviewedBudget(new Transaction({ feePayer: owner.publicKey,
      recentBlockhash: Keypair.generate().publicKey.toBase58() }).add(ix));
    tx.sign(owner);
    return tx.serialize();
  };
  for (const ix of canonical) {
    const wire = signedWire(ix);
    const checked = await validatePacket(connection, wire.toString("base64"), true);
    assert.deepEqual(Buffer.from(checked.wire), wire);
    const oracle = ix.keys.find(key => key.pubkey.equals(feed));
    assert.ok(oracle);
    oracle.pubkey = Keypair.generate().publicKey;
    await assert.rejects(validatePacket(connection, signedWire(ix).toString("base64"), true), /account keys|instruction/);
  }
});

test("gateway allows only the canonical funded opening sequences", async () => {
  const connection = new Connection("http://127.0.0.1:1");
  const owner = Keypair.generate();
  const sdk = dardoInstructions({ connection });
  const amount = 100000n;
  const intent = { nonce: 0n, sequence: 42n, expiresAtSlot: 100n, limitPrice: 1000n, maxOpenFee: 60n };
  const create = await sdk.initializeMargin(MARKET, owner.publicKey);
  const deposit = value => sdk.changeMargin(MARKET, owner.publicKey, "deposit", value);
  const open = nonce => sdk.open(MARKET, owner.publicKey, "short", amount, 1, { ...intent, nonce }, "live");
  const [full, partial, excess, zero, start, later] = await Promise.all([
    deposit(amount + intent.maxOpenFee), deposit(25000n), deposit(amount + intent.maxOpenFee + 1n), deposit(0n), open(0n), open(3n),
  ]);
  const close = await sdk.close(MARKET, owner.publicKey, 0n, { ...intent, minPayout: 0n }, "live");
  const foreign = await sdk.changeMargin(Keypair.generate().publicKey, owner.publicKey, "deposit", 25000n);
  const wire = instructions => {
    const tx = withReviewedBudget(new Transaction({ feePayer: owner.publicKey,
      recentBlockhash: Keypair.generate().publicKey.toBase58() }).add(...instructions));
    tx.sign(owner);
    return tx.serialize();
  };
  for (const instructions of [[start], [partial, later], [create, full, start]]) {
    const original = wire(instructions);
    const checked = await validatePacket(connection, original.toString("base64"), true);
    assert.deepEqual(Buffer.from(checked.wire), original);
  }
  for (const instructions of [[start, partial], [create, start], [create, partial, start], [create, full, later],
    [full, create, start], [partial, close], [excess, later], [zero, later], [foreign, later], [create, full, full, start]]) {
    await assert.rejects(validatePacket(connection, wire(instructions).toString("base64"), true), /invalid_parameters|account keys|instruction/);
  }
});


test("gateway fails closed when a provider returns a slot below the requested floor", async () => {
  const connection = new Connection("http://127.0.0.1:1");
  const gateway = createGateway({ connection: () => connection, call: async () => ({ result: 19 }) });
  await assert.rejects(gateway({ jsonrpc: "2.0", id: 1, method: "getSlot",
    params: [{ commitment: "confirmed", minContextSlot: 20 }] }), /stale_context/);
});

test("malformed upstream encoding or error envelopes are never retried", async () => {
  let calls = 0;
  const rpc = heliusTransport(new URL("https://devnet.helius-rpc.com"), async (_url, request) => {
    const { method, id } = JSON.parse(request.body);
    if (method === "getGenesisHash") return Response.json({ jsonrpc: "2.0", id, result: DEVNET_GENESIS });
    calls++;
    return method === "getSlot" ? new Response(Uint8Array.of(255)) : Response.json({ jsonrpc: "2.0", id, error: null });
  });
  await assert.rejects(rpc.call({ method: "getSlot" }), /invalid_response/);
  await assert.rejects(rpc.call({ method: "getBlockHeight" }), /invalid_response/);
  assert.equal(calls, 2);
});

test("private Codespaces rewritten origin remains narrowly scoped", () => {
  const origin = "https://dar-test-3000.app.github.dev";
  const headers = {
    host: "localhost:3000",
    "x-forwarded-host": new URL(origin).host,
    origin: "http://localhost:3000",
    referer: origin + "/",
    "sec-fetch-site": "same-origin",
  };

  const check = overrides => isPrivateRequest(
    new Request("http://localhost:3000/api/terminal", {
      method: "POST",
      headers: { ...headers, ...overrides },
    }), origin
  );

  assert.equal(check({}), true);
  assert.equal(check({ referer: "" }), false);
  assert.equal(check({ referer: "https://evil.invalid/" }), false);
  assert.equal(check({ origin: "http://evil.invalid" }), false);
  assert.equal(check({ origin: "http://localhost:3001" }), false);
  assert.equal(check({ "x-forwarded-host": "evil.invalid" }), false);
  assert.equal(check({ "sec-fetch-site": "cross-site" }), false);
  assert.equal(check({ "sec-fetch-site": "same-site" }), false);
});

test("source outage blocks signed and unsigned openings, rechecks at send, and preserves valid exits", async t => {
  const counts = { sim: 0, send: 0 };
  const connection = new Connection("http://127.0.0.1:1", { fetch: async (_url, request) => {
    const { method, id } = JSON.parse(request.body);
    assert.equal(method, "getFeeForMessage");
    return Response.json({ jsonrpc: "2.0", id, result: { context: { slot: 1 }, value: 5000 } });
  } });
  const sdk = dardoInstructions({ connection });
  const owner = Keypair.generate();
  const review = { sequence: 3n, expiresAtSlot: 100n, nonce: 0n };
  const open = await sdk.open(MARKET, owner.publicKey, "long", 100000n, 1, { ...review, limitPrice: 1000n, maxOpenFee: 60n }, "live");
  const close = await sdk.close(MARKET, owner.publicKey, 0n, { ...review, minPayout: 1n }, "live");
  const { encodeSignature } = await import("../../packages/sdk/instructions.ts");
  let checks = [];
  const gateway = createGateway({ connection: () => connection, call: async body => {
    if (body.method === "sendTransaction") {
      counts.send++;
      return { result: encodeSignature(Transaction.from(Buffer.from(body.params[0], "base64")).signature) };
    }
    counts.sim++;
    return { result: { value: { err: null } } };
  } }, async () => checks.shift() === true);
  const tx = (ix, sign) => {
    const transaction = withReviewedBudget(new Transaction({ feePayer: owner.publicKey,
      recentBlockhash: Keypair.generate().publicKey.toBase58() }).add(ix));
    if (sign) transaction.sign(owner);
    return transaction.serialize({ requireAllSignatures: sign, verifySignatures: sign }).toString("base64");
  };
  const call = (method, params) => gateway({ jsonrpc: "2.0", id: 6, method, params });
  const simulate = (wire, signed) => call("simulateTransaction", [wire, { commitment: "confirmed", encoding: "base64", sigVerify: signed, replaceRecentBlockhash: false }]);
  const send = wire => call("sendTransaction", [wire, { encoding: "base64", maxRetries: 2, preflightCommitment: "confirmed", minContextSlot: 1 }]);
  await assert.rejects(simulate(tx(open, false), false), /opening_suspended/);
  await assert.rejects(simulate(tx(open, true), true), /opening_suspended/);
  const signed = tx(open, true);
  checks = [true, false];
  await assert.rejects(send(signed), /opening_suspended/);
  assert.deepEqual(counts, { sim: 0, send: 0 });
  checks = [true, true];
  await send(signed);
  await send(tx(close, true));
  assert.equal(counts.send, 2);
  const batch = Array.from({ length: 12 }, (_, index) => ({ signed: index % 2 === 0, wire: tx(close, index % 2 === 0) }));
  const durations = await Promise.all(batch.map(async item => {
    const start = performance.now();
    await simulate(item.wire, item.signed);
    return performance.now() - start;
  }));
  durations.sort((a, b) => a - b);
  assert.deepEqual(counts, { sim: 12, send: 2 });
  t.diagnostic(JSON.stringify({ concurrentSimulations: batch.length, signed: 6, unsigned: 6,
    p50: Number(durations[5].toFixed(2)), p95: Number(durations[11].toFixed(2)), upstream: "fixture" }));
});
