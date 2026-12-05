import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { BorshAccountsCoder, utils } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { APPROVED } from "./manifest.mjs";
import { configuredGovernor } from "../market-data/governor.mjs";
const OLD_SHA="7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234",NEW_SHA="ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057";
function artifact(path,version){
 const data=readFileSync(path);
 assert.equal(sha256(data),version==="previous"?OLD_SHA:NEW_SHA,"Artifact hash mismatch");
 assert.ok(data.length>=64&&data.length<=2000000&&data.subarray(0,6).toString("hex")==="7f454c460201"&&data.readUInt16LE(18)===247&&data.readUInt32LE(48)===3,"Unreviewed SBPF artifact");
 return data;
}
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
  const [previousPath,candidatePath,mode,bufferAddress] = process.argv.slice(2);
  assert.ok((mode==="quote"&&!bufferAddress&&process.argv.length===5)||(["absent","staged","installed","bootstrapped"].includes(mode)&&bufferAddress&&process.argv.length===6),"Invalid candidate preflight mode");
  const installed=["installed","bootstrapped"].includes(mode)?"candidate":"previous",recovery=new PublicKey("BrNhqJaxXVWg36d64TFFtB1XLgFRcmNTMYyARnFe7ZEj"),prior=new PublicKey("DqMsLKoPV77wQiYKAyh9c4AsrgN4H3dAmqsvdggQ19ot");
  const buffer=bufferAddress?new PublicKey(bufferAddress):null;
  assert.ok(!buffer||![program,programData,payer,authority,recovery,prior,PublicKey.default].some(k=>k.equals(buffer)),"Candidate address collision");
  const artifacts = { previous: artifact(previousPath, "previous"), candidate: artifact(candidatePath, "candidate") };
  assert.ok(Object.hasOwn(artifacts, installed), "Installed ELF must be previous or candidate");
  const url = endpoint();
  const governor=configuredGovernor();assert.ok(governor,"Shared RPC budget required");
  let calls=0;
  const readMethods=new Set(["getGenesisHash","getMultipleAccounts","getProgramAccounts","getMinimumBalanceForRentExemption","getVersion","getLatestBlockhash","getFeeForMessage","simulateTransaction"]);
  async function rpc(method, params = []) {
    assert.ok(readMethods.has(method)&&++calls<=24,"Read-only RPC bound");
    assert.equal(governor.take(method,params,1),null,"Shared RPC budget denied");
    let response;
    try {
      response = await fetch(url, { method: "POST", redirect: "error", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12000) });
    } catch { throw new Error(`${method} transport failed`); }
    assert.ok(response.ok, `${method} HTTP ${response.status}`);
    const reader=response.body.getReader();const chunks=[];let total=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;assert.ok(total<=3_200_000,"RPC response exceeds bound");chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
    const body=JSON.parse(Buffer.concat(chunks,total).toString("utf8"));
    assert.ok(body.result !== null && body.result !== undefined && !body.error, `${method} RPC ${body.error?.code ?? "missing result"}`);
    return body.result;
  }
  assert.equal(await rpc("getGenesisHash"), genesis, "Wrong cluster");
  const keys = [program.toBase58(), programData.toBase58(), payer.toBase58(), authority.toBase58(), ...features.map(([, id]) => id)];

  const minimum=installed==="candidate"?Number(process.env.DARDO_FINALIZED_UPGRADE_SLOT):529698139;
  assert.ok(Number.isSafeInteger(minimum)&&minimum>=529698139,"Invalid finalized slot floor");
  const state = await rpc("getMultipleAccounts", [keys, { encoding: "base64", ...finalized, minContextSlot:minimum }]);
  assert.ok(Number.isSafeInteger(state.context.slot)&&state.context.slot>=minimum&&state.value.length===keys.length,"Finalized context floor");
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
  assert.ok([payerInfo,authorityInfo].every(x=>x?.owner===SystemProgram.programId.toBase58()&&!x.executable&&decode(x).data.length===0&&Number.isSafeInteger(x.lamports)&&x.lamports>=0),"Unexpected payer or authority account");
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
  let inventoryIdl;
  {
    const raw = readFileSync(".dardo-data/wallet-first-fixture/adaptive_perps.json");
    assert.equal(sha256(raw),"95863393c2d7f39028d799c919b205072ae1ab827faacca23b4d322889bf9a37","Unexpected wallet-first IDL");
    inventoryIdl=JSON.parse(raw);
    assert.equal(inventoryIdl.address,program.toBase58());
    // Generated IDL includes the absolute-reserve policy accounts already deployed.
    assert.ok(inventoryIdl.accounts.some(x=>x.name==="ProfitPolicy"),"Missing profit policy layout");
    assert.equal(current.slot,installed==="previous"?529549312:minimum,"Unexpected installed deployment slot");
  }
  assert.ok(Array.isArray(scan.value)&&scan.value.length<=256,"Inventory exceeds reviewed private bound");
  let legacy=scan.value;
  if(mode==="bootstrapped"){
    const config=new PublicKey(pda("config")),master=new PublicKey(pda("hybrid-master",config)),market=new PublicKey("6tHufjgeaZdhTvDqSv1aMGBEVz69isf1aEavZqfY8WgB");
    const bucket=PublicKey.findProgramAddressSync([Buffer.from("hybrid-bucket"),master.toBuffer(),market.toBuffer()],program)[0].toBase58();
    const expected=new Set([master.toBase58(),pda("hybrid-treasury",master),pda("hybrid-margin",master),bucket]);
    assert.equal(scan.value.filter(x=>expected.has(x.pubkey)).length,4,"Expected exactly four bootstrap accounts");
    legacy=scan.value.filter(x=>!expected.has(x.pubkey));
    // The bootstrap operator separately validates all four exact account bytes.
    assert.equal(legacy.length,27,"Legacy account count changed");
  }
  const reconciled=inventory(legacy,inventoryIdl,nativeRent);
  if(process.env.DARDO_EXPECTED_INVENTORY)assert.equal(reconciled.digest,process.env.DARDO_EXPECTED_INVENTORY,"Legacy inventory changed");
  const inventoryBlocker=null;
  const retained=await rpc("getMultipleAccounts",[[recovery.toBase58(),prior.toBase58(),...(buffer?[buffer.toBase58()]:[])],{...scoped,encoding:"base64"}]);
  assert.ok(retained.context.slot>=state.context.slot&&retained.value.length===(buffer?3:2),"Buffer context");
  assert.equal(retained.value[1],null,"Superseded recovery must remain absent");
  const recoveryAccount=decode(retained.value[0]);verifyBuffer(recoveryAccount,artifacts.previous,authority);
  assert.ok(lamports(recoveryAccount.lamports)>=lamports(previousBufferRent),"Recovery buffer rent shortfall");
  const recoveryReport={address:recovery.toBase58(),sha:OLD_SHA,lamports:recoveryAccount.lamports,authority:authority.toBase58()};
  if(mode==="absent"||installed==="candidate")assert.equal(retained.value[2],null,"Candidate buffer must be absent");
  let staged=null;
  const actualBookRows=scan.value.filter(({account})=>Buffer.from(account.data[0],"base64").subarray(0,8).equals(Buffer.from(inventoryIdl.accounts.find(x=>x.name==="MarketBook").discriminator))).map(({pubkey,account})=>{const row=new BorshAccountsCoder(inventoryIdl).decode("MarketBook",decode(account).data);return {address:pubkey,market:row.market.toBase58(),active:row.active,cap:row.terms.cap,reserved:String(row.reserved),totalLocked:String(row.total_locked),longOi:String(row.long_oi),shortOi:String(row.short_oi)};});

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
  const delta=Math.max(0,candidateRent-previousRent),peak=candidateBufferRent+delta+(Math.ceil(artifacts.candidate.length/512)+100)*writeFee+4*finalizeFee;
  const remaining=delta+4*finalizeFee;
  if(mode==="staged"){
    const a=decode(retained.value[2]);verifyBuffer(a,artifacts.candidate,authority);
    assert.ok(lamports(a.lamports)>=lamports(candidateBufferRent),"Candidate buffer rent shortfall");
    const message=tx(upgradeInstructions(buffer,authority,payer).slice(1));
    const sim=await rpc("simulateTransaction",[message.serialize({requireAllSignatures:false}).toString("base64"),{...scoped,encoding:"base64",sigVerify:false,replaceRecentBlockhash:false}]);
    assert.ok(sim.context.slot>=state.context.slot&&sim.value.err===null&&Number.isSafeInteger(sim.value.unitsConsumed)&&sim.value.unitsConsumed>0,"Unsigned loader upgrade simulation rejected");
    staged={address:buffer.toBase58(),sha:NEW_SHA,lamports:a.lamports,authority:authority.toBase58(),unsignedUpgradeCU:sim.value.unitsConsumed,simulationContext:sim.context.slot};
  }
  const needed=installed==="candidate"?0:mode==="staged"?remaining:peak;
  const quote={peakLamports:peak,remainingUpgradeLamports:remaining,headroomFloor:100000000,shortfallLamports:Math.max(0,needed+100000000-payerInfo.lamports),candidateBytes:artifacts.candidate.length,previousBytes:artifacts.previous.length};
  console.log(JSON.stringify({version:version["solana-core"],slot:state.context.slot,inventorySlot:scan.context.slot,current,active,payerLamports:payerInfo.lamports,authorityLamports:authorityInfo.lamports,rent:{previousRent,candidateRent,previousBufferRent,candidateBufferRent},fees:{writeFee,extensionFee,finalizeFee},inventory:reconciled,inventoryBlocker,books:actualBookRows,recovery:recoveryReport,staged,quote,calls,executionAuthorized:false},null,2));

}

main().catch(error => {
  // Avoid leaking URLs or response bodies that can carry RPC credentials.
  console.error(error instanceof assert.AssertionError ? `H5.3c candidate preflight blocked: ${error.message.split("\n")[0]}` :
    /^\w+ transport failed$/.test(error?.message) ? `H5.3c candidate preflight blocked: ${error.message}` : "H5.3c candidate preflight blocked by configuration or an invalid response");
  process.exitCode = 1;
});
