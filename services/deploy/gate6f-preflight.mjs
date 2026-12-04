import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { BorshAccountsCoder, utils } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { APPROVED } from "./manifest.mjs";
import { artifact } from "./gate6f-artifacts.mjs";
import { checkedIdl, extendInstruction, FEATURES, METADATA, MINIMUM_EXTEND_BYTES,
  program, programData, sha256, upgradeInstructions, verifyBuffer, verifyDeployment } from "./gate5e-rehearsal.mjs";
import { LOADER, writeTransaction } from "./upload-plan.mjs";

const genesis = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const featureOwner = "Feature111111111111111111111111111111111111";
const payer = new PublicKey(APPROVED.deployer);
const authority = new PublicKey(APPROVED.upgrade);
const finalized = { commitment: "finalized" };
const features = Object.entries(FEATURES);
const pda = (label, address) => PublicKey.findProgramAddressSync(address ?
  [Buffer.from(label), address.toBuffer()] : [Buffer.from(label)], program)[0].toBase58();

function endpoint() {
  if (process.env.DARDO_UPGRADE_RPC) {
    const url = new URL(process.env.DARDO_UPGRADE_RPC);
    assert.ok(url.protocol === "https:" && !url.port && !url.username && !url.password && !url.hash && url.pathname === "/" &&
      ["devnet.helius-rpc.com", "api.devnet.solana.com"].includes(url.hostname), "An explicit approved Devnet HTTPS RPC is required");
    return url;
  }
  const key = process.env.HELIUS_API_KEY || process.env.HELIUS_FREE_API;
  assert.ok(key, "No approved Devnet RPC configured");
  const url = new URL("https://devnet.helius-rpc.com/");
  url.searchParams.set("api-key", key);
  return url;
}

const lamports = value => {
  assert.ok(Number.isSafeInteger(value) && value >= 0, "Invalid lamport value");
  return BigInt(value);
};
const decode = account => {
  assert.ok(account?.data?.[1] === "base64" && typeof account.data[0] === "string", "Missing account data");
  return { ...account, owner: new PublicKey(account.owner), data: Buffer.from(account.data[0], "base64") };
};

function inventory(entries, idl, nativeRent) {
  const coder = new BorshAccountsCoder(idl);
  const discriminators = new Map(idl.accounts.map(item => [Buffer.from(item.discriminator).toString("hex"), item.name]));
  // Gate 4D left these two account types on Devnet. Their deployment is not part of Gate 5E.
  discriminators.set("dbe7b287d19352e5", "PilotEnvelope");
  discriminators.set("328c7c8e1abe92ff", "PilotBudget");
  const accounts = new Map(entries.map(({ pubkey, account }) => {
    const raw = decode(account);
    const kind = discriminators.get(raw.data.subarray(0, 8).toString("hex"));
    assert.ok(raw.owner.equals(program) && !raw.executable && kind, "Unexpected Dardo account layout or owner");
    return [pubkey, { kind, raw }];
  }));
  assert.equal(accounts.size, entries.length, "Duplicate account in inventory");
  const byType = kind => [...accounts.entries()].filter(([, row]) => row.kind === kind)
    .map(([key, row]) => [key, coder.decode(kind, row.raw.data)]);
  const configs = byType("GlobalConfig");
  assert.equal(configs.length, 1, "Unexpected config count");
  const [[config, root]] = configs;
  assert.equal(config, pda("config"));
  assert.equal(root.admin.toBase58(), APPROVED.admin);
  assert.equal(root.risk_authority.toBase58(), APPROVED.risk);
  const markets = new Map(byType("Market"));
  assert.ok(markets.size > 0, "No markets returned by inventory RPC");
  assert.equal(byType("TradePosition").length, 0, "Open position found");
  const margins = byType("UserMargin");
  const lp = byType("LpPosition");
  const books = byType("MarketBook");
  assert.ok(books.length > 0, "No market books returned by inventory RPC");
  const knownBooks = new Set(books.map(([, book]) => book.market.toBase58()));
  assert.ok([...margins, ...lp].every(([, row]) => knownBooks.has(row.market.toBase58())), "Unbooked wallet account");
  const marketRows = books.map(([key, book]) => {
    const market = book.market.toBase58();
    assert.ok(markets.has(market) && key === pda("market-book", book.market) && book.config.toBase58() === config,
      "Market book linkage mismatch");
    for (const field of ["reserved", "total_locked", "long_oi", "short_oi"]) assert.ok(book[field].isZero(), `Exposure on ${market}: ${field}`);
    const sum = (rows, field) => rows.filter(([, row]) => row.market.equals(book.market))
      .reduce((total, [, row]) => total + BigInt(row[field].toString()), 0n);
    assert.equal(sum(margins, "locked"), 0n);
    assert.equal(sum(margins, "free"), BigInt(book.total_free.toString()));
    assert.equal(sum(lp, "shares"), BigInt(book.total_shares.toString()));
    for (const [seed, field] of [["lp-vault", "lp_capital"], ["margin-vault", "total_free"], ["fee-vault", "protocol_fees"]]) {
      const vault = accounts.get(pda(seed, book.market));
      assert.ok(vault?.kind === "NativeVault" && coder.decode(vault.kind, vault.raw.data).market.equals(book.market), "Vault linkage mismatch");
      assert.ok(lamports(vault.raw.lamports) >= lamports(nativeRent) + BigInt(book[field].toString()), "Vault backing shortfall");
    }
    return { market, lpCapital: book.lp_capital.toString(), totalFree: book.total_free.toString(),
      totalShares: book.total_shares.toString(), protocolFees: book.protocol_fees.toString() };
  });
  for (const row of markets.values()) assert.equal(row.config.toBase58(), config, "Market config mismatch");
  const pilot = [...accounts.entries()].filter(([, row]) => row.kind === "PilotEnvelope" || row.kind === "PilotBudget");
  const pilotEnvelopes = pilot.filter(([, row]) => row.kind === "PilotEnvelope");
  const pilotBudgets = pilot.filter(([, row]) => row.kind === "PilotBudget");
  assert.ok(pilot.length === 0 || pilotEnvelopes.length === 1, "Unexpected Pilot envelope count");
  const pilotRows = pilotBudgets.map(([address, { raw }]) => {
    assert.equal(raw.data.length, 56, "Pilot budget layout mismatch");
    const market = new PublicKey(raw.data.subarray(8, 40));
    assert.ok(knownBooks.has(market.toBase58()) && pda("pilot-budget-v1", market) === address, "Pilot budget linkage mismatch");
    const cap = raw.data.readBigUInt64LE(40), spent = raw.data.readBigUInt64LE(48);
    assert.ok(spent <= cap, "Pilot budget exceeded");
    return { market: market.toBase58(), cap: String(cap), spent: String(spent) };
  });
  if (pilotEnvelopes.length) {
    const [[address, { raw }]] = pilotEnvelopes;
    assert.ok(raw.data.length === 24 && pda("pilot-global-v1") === address, "Pilot envelope layout mismatch");
    const allocated = raw.data.readBigUInt64LE(16);
    assert.ok(allocated <= raw.data.readBigUInt64LE(8) && allocated === pilotRows.reduce((n, row) => n + BigInt(row.cap), 0n),
      "Pilot envelope allocations do not reconcile");
  }
  const digest = sha256(Buffer.from(JSON.stringify([...accounts.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([address, { raw }]) => [address, raw.lamports, raw.data.toString("base64")]))));
  return { accounts: accounts.size, markets: [...markets.keys()].sort(), books: marketRows, pilot: pilotRows, openPositions: 0, digest };
}

async function main() {
  const [previousPath, candidatePath, installed, staged, bufferAddress] = process.argv.slice(2);
  const artifacts = { previous: artifact(previousPath, "previous"), candidate: artifact(candidatePath, "candidate") };
  assert.ok(Object.hasOwn(artifacts, installed), "Installed ELF must be previous or candidate");
  assert.ok((!staged && !bufferAddress) || (Object.hasOwn(artifacts, staged) && bufferAddress), "Invalid staged buffer arguments");
  const buffer = bufferAddress ? new PublicKey(bufferAddress) : null;
  const url = endpoint();
  async function rpc(method, params = []) {
    let response;
    try {
      response = await fetch(url, { method: "POST", redirect: "error", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12000) });
    } catch { throw new Error(`${method} transport failed`); }
    assert.ok(response.ok, `${method} HTTP ${response.status}`);
    const body = await response.json();
    assert.ok(body.result !== null && body.result !== undefined && !body.error, `${method} RPC ${body.error?.code ?? "missing result"}`);
    return body.result;
  }
  assert.equal(await rpc("getGenesisHash"), genesis, "Wrong cluster");
  const keys = [program.toBase58(), programData.toBase58(), payer.toBase58(), authority.toBase58(), ...features.map(([, id]) => id)];
  if (buffer) keys.push(buffer.toBase58());
  const state = await rpc("getMultipleAccounts", [keys, { encoding: "base64", ...finalized }]);
  const [programInfo, dataInfo, payerInfo, authorityInfo, ...tail] = state.value;
  const active = Object.fromEntries(features.map(([name], index) => {
    const info = tail[index];
    if (info === null) return [name, null];
    const feature = decode(info);
    assert.ok(feature.owner.toBase58() === featureOwner && !feature.executable && feature.data.length === 9 &&
      [0, 1].includes(feature.data[0]), `Unexpected feature account ${name}`);
    const activation = Number(feature.data.readBigUInt64LE(1));
    return [name, feature.data[0] === 1 && activation <= state.context.slot ? activation : null];
  }));
  assert.ok(active.sbpfV3 && active.rejectLegacy && active.autoResize, "Devnet loader profile changed. Owner runbook requires active automatic resizing.");
  assert.ok(payerInfo?.owner === SystemProgram.programId.toBase58() && authorityInfo?.owner === SystemProgram.programId.toBase58(), "Unexpected payer or authority account");
  const current = verifyDeployment(decode(programInfo), decode(dataInfo), artifacts[installed], authority);
  const rent = bytes => rpc("getMinimumBalanceForRentExemption", [bytes, finalized]);
  const scoped = { ...finalized, minContextSlot: state.context.slot };
  const [scan, nativeRent, version, previousRent, candidateRent, extendedRent, previousBufferRent, candidateBufferRent, block] =
    await Promise.all([rpc("getProgramAccounts", [program.toBase58(), { ...scoped, encoding: "base64", withContext: true }]),
      rent(40), rpc("getVersion"), rent(METADATA.programData + artifacts.previous.length), rent(METADATA.programData + artifacts.candidate.length),
      rent(METADATA.programData + artifacts.previous.length + MINIMUM_EXTEND_BYTES), rent(METADATA.buffer + artifacts.previous.length),
      rent(METADATA.buffer + artifacts.candidate.length), rpc("getLatestBlockhash", [scoped])]);
  assert.ok(scan.context.slot >= state.context.slot && block.context.slot >= state.context.slot, "RPC snapshot below context floor");
  assert.ok(lamports(current.lamports) >= lamports(installed === "previous" ? previousRent : candidateRent), "ProgramData rent shortfall");
  let inventoryIdl = checkedIdl();
  if (process.env.DARDO_WALLET_FIRST_PREFLIGHT === "1") {
    const raw = readFileSync(".dardo-data/wallet-first-fixture/adaptive_perps.json");
    assert.equal(sha256(raw),"95863393c2d7f39028d799c919b205072ae1ab827faacca23b4d322889bf9a37","Unexpected wallet-first IDL");
    inventoryIdl=JSON.parse(raw);
    assert.equal(inventoryIdl.address,program.toBase58());
    // Generated IDL includes the absolute-reserve policy accounts already deployed.
    assert.ok(inventoryIdl.accounts.some(x=>x.name==="ProfitPolicy"),"Missing profit policy layout");
    if(installed==="previous")assert.equal(current.slot,529520419,"Unexpected installed pilot slot");
  }
  const reconciled = inventory(scan.value, inventoryIdl, nativeRent);
  if (process.env.DARDO_EXPECTED_INVENTORY) assert.equal(reconciled.digest, process.env.DARDO_EXPECTED_INVENTORY, "Program-owned accounts changed");
  const recentBlockhash = block.value.blockhash;
  const tx = instructions => new Transaction({ feePayer: payer, recentBlockhash }).add(...instructions);
  const fee = async transaction => {
    const quote = await rpc("getFeeForMessage", [transaction.serializeMessage().toString("base64"), scoped]);
    assert.ok(quote.context.slot >= state.context.slot, "Fee quote is below context floor");
    return Number(lamports(quote.value));
  };
  const synthetic = new PublicKey("SysvarRent111111111111111111111111111111111");
  const write = writeTransaction({ payer, authority, buffer: synthetic, blockhash: recentBlockhash }, 0, Buffer.of(0), false);
  const [writeFee, extensionFee, finalizeFee] = await Promise.all([fee(write), fee(tx([extendInstruction(payer, MINIMUM_EXTEND_BYTES)])),
    fee(tx(upgradeInstructions(synthetic, authority, payer).slice(1)))]);
  let unsignedUpgrade = null;
  if (buffer) {
    const account = decode(tail[features.length]);
    verifyBuffer(account, artifacts[staged], authority);
    assert.ok(lamports(account.lamports) >= lamports(staged === "previous" ? previousBufferRent : candidateBufferRent), "Buffer rent shortfall");
    const message = tx(upgradeInstructions(buffer, authority, payer).slice(1));
    const simulation = await rpc("simulateTransaction", [message.serialize({ requireAllSignatures: false }).toString("base64"),
      { ...scoped, encoding: "base64", sigVerify: false, replaceRecentBlockhash: false }]);
    assert.ok(simulation.context.slot >= state.context.slot && simulation.value.err === null, "Unsigned upgrade simulation rejected");
    unsignedUpgrade = { units: simulation.value.unitsConsumed, buffer: buffer.toBase58(), staged };
  }
  let receipt = null;
  if (process.env.DARDO_UPGRADE_SIGNATURE || process.env.DARDO_USED_BUFFER) {
    const signature = process.env.DARDO_UPGRADE_SIGNATURE;
    assert.ok(!buffer && /^[1-9A-HJ-NP-Za-km-z]{86,88}$/.test(signature ?? ""), "Expected a finalized upgrade signature");
    const usedBuffer = new PublicKey(process.env.DARDO_USED_BUFFER).toBase58();
    const result = await rpc("getTransaction", [signature, { ...finalized, encoding: "json", maxSupportedTransactionVersion: 1 }]);
    const { message, signatures } = result.transaction;
    assert.ok(result.meta?.err === null && signatures[0] === signature && result.slot === current.slot,
      "Upgrade receipt does not match the finalized deployment slot");
    const loaded = result.meta.loadedAddresses;
    const keys = [...message.accountKeys, ...(loaded?.writable ?? []), ...(loaded?.readonly ?? [])];
    assert.ok(keys[0] === payer.toBase58() && keys.slice(0, message.header.numRequiredSignatures).includes(authority.toBase58()),
      "Unexpected upgrade receipt signers");
    assert.ok(message.instructions.some(ix => {
      if (keys[ix.programIdIndex] !== LOADER.toBase58() || typeof ix.data !== "string") return false;
      return Buffer.from(utils.bytes.bs58.decode(ix.data)).equals(Buffer.from([3, 0, 0, 0])) &&
        [programData.toBase58(), program.toBase58(), usedBuffer, payer.toBase58()].every((key, i) => keys[ix.accounts[i]] === key) &&
        keys[ix.accounts[6]] === authority.toBase58();
    }), "Finalized receipt lacks the reviewed upgrade instruction");
    receipt = { signature, slot: result.slot, buffer: usedBuffer };
  }
  console.log(JSON.stringify({ version: version["solana-core"], slot: state.context.slot, inventorySlot: scan.context.slot, current,
    active, payer: payer.toBase58(), authority: authority.toBase58(), payerLamports: payerInfo.lamports, authorityLamports: authorityInfo.lamports,
    rent: { previousRent, candidateRent, extendedRent, previousBufferRent, candidateBufferRent }, fees: { writeFee, extensionFee, finalizeFee },
    inventory: reconciled, unsignedUpgrade, receipt }, null, 2));
}

main().catch(error => {
  // Avoid leaking URLs or response bodies that can carry RPC credentials.
  console.error(error instanceof assert.AssertionError ? `Gate 6F read-only preflight blocked: ${error.message.split("\n")[0]}` :
    /^\w+ transport failed$/.test(error?.message) ? `Gate 6F read-only preflight blocked: ${error.message}` : "Gate 6F read-only preflight blocked by configuration or an invalid response");
  process.exitCode = 1;
});
