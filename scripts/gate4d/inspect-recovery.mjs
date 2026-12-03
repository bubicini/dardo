// Public, read-only recovery diagnostics. No custody files or signatures required.
import { PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { helius, requireCluster } from "../../services/live/runtime.mjs";
import { APPROVED, PROGRAM_ID } from "../../services/deploy/manifest.mjs";
import { pilotInstructions } from "../../packages/sdk/pilot.ts";
import { marketAccounts, marginAddress, pilotBudgetAddress, traderAccounts } from "../../packages/sdk/instructions.ts";

let stage = "connect";
try {
  const rpc = helius("devnet");
  await requireCluster(rpc);
  const c = rpc.connection;
  const programId = new PublicKey(PROGRAM_ID);
  const publisher = new PublicKey("TqeTqrZGpC4UMM1ffeiDgkxTVSL6sYmSgtZKJw7zfU6");
  const trader = new PublicKey("6RidDTKXk2thdgyBYNnoKtPY9AWT2Wb4W64LA2wpn9wp");
  const keeper = new PublicKey("7iSoktwYU6FZsowRhZpqpFjhj69ws4dpEEEBeWcnFghg");
  const admin = new PublicKey(APPROVED.admin);
  const pda = (seed,...parts) => PublicKey.findProgramAddressSync([Buffer.from(seed),...parts],programId)[0];
  const market = pda("market", publisher.toBuffer(), new PublicKey("So11111111111111111111111111111111111111112").toBuffer(),Buffer.from([3,0]));
  const a = marketAccounts(market,"pilot");
  const coder = pilotInstructions({connection:c}).program.coder.accounts;
  const fields = (obj, names) => Object.fromEntries(names.map(name=>[name,obj[name]?.toString()??null]));
  stage = "confirmed account snapshot";
  const {context,value:v} = await c.getMultipleAccountsInfoAndContext([
    a.book,a.feed,pilotBudgetAddress(market),marginAddress(market,trader),
    ...[0n,1n,2n].map(n=>traderAccounts(market,trader,n).position),SYSVAR_CLOCK_PUBKEY,
    admin,trader,publisher,keeper,a.lpVault,a.marginVault,a.feeVault
  ],"confirmed");
  const read = (i,name) => {
    if (!v[i]) return null;
    if (!v[i].owner.equals(programId)) throw Error("Account owner mismatch");
    return coder.decode(name,v[i].data);
  };
  const book=read(0,"marketBook"),feed=read(1,"priceFeed"),budget=read(2,"pilotBudget"),margin=read(3,"userMargin");
  if (!book || !feed || !budget || !margin || v[7]?.data.length!==40) throw Error("Expected pilot accounts missing");
  const now=v[7].data.readBigInt64LE(32);
  const history=feed.history.filter(x=>BigInt(x.sequence.toString())>0n).map(x=>({sequence:x.sequence.toString(),timestamp:x.timestamp.toString()}));
  history.sort((x,y)=>BigInt(x.sequence)<BigInt(y.sequence)?-1:BigInt(x.sequence)>BigInt(y.sequence)?1:0);
  console.log(JSON.stringify({slot:context.slot,market:market.toBase58(),clock:now.toString(),
    book:fields(book,["active","maxLeverage","lpCapital","reserved","totalShares","totalFree","totalLocked","longOi","shortOi","protocolFees"]),
    feed:{...fields(feed,["status","coherent","len","head","padding","sourceSlot","receivedAt"]),latest:fields(feed.latest,["sequence","timestamp","markHi","markLo"]),ageSeconds:(now-BigInt(feed.latest.timestamp.toString())).toString(),history},
    budget:fields(budget,["cap","spent"]),margin:fields(margin,["free","locked","nextNonce"]),
    positions:[0,1,2].map((nonce)=>{const p=read(4+nonce,"tradePosition");return {nonce,present:!!p,...(p?fields(p,["margin","leverage","entry","notional","reserve"]):{})}}),
    balancesLamports:Object.fromEntries(["admin","trader","publisher","keeper","lpVault","marginVault","feeVault"].map((n,i)=>[n,v[8+i]?.lamports??0]))
  },null,2));
  stage = "public transaction receipts";
  const signatures={
    lastSmokePrice:"3Z7Nxj6xVnuJ8vVkq81F6WYDwy75rDUdQnbSLGHJmFsDv3jqCaTsh1b6Uo24twU3oNDY6sVN9ThNRz6R7PZGBwLh",
    pause:"5UCWYEnwQFeR2FQ6RUh5gZdc4Yp13wEG5uDFoNZPQcNnTF1bWGXbResvKAeGiaHn8FSqMy5fZ9oH9Rsd7mw2c8yT",
    lastDrainPrice:"38RsLxMRvYJfbmGcziB7HYRrRfZAB1YXtBZ5q2wQYydsbMzthZbNzckGtb5SqJiNt235ocGjyDxBde2ptPWMJrAH"
  };
  const statuses=(await c.getSignatureStatuses(Object.values(signatures),{searchTransactionHistory:true})).value;
  for (const [i,[label,signature]] of Object.entries(signatures).entries()) {
    const tx=await c.getTransaction(signature,{commitment:"confirmed",maxSupportedTransactionVersion:0});
    console.log(JSON.stringify({label,signature,status:statuses[i],slot:tx?.slot??null,err:tx?.meta?.err??null,
      programErrors:(tx?.meta?.logMessages??[]).filter(s=>/AnchorError|Error Code:|Error Number:|failed:|panicked/i.test(s)).slice(0,12)}));
  }
} catch {
  console.error("Read-only diagnostic stopped at "+stage+". No transactions sent.");
  process.exitCode=1;
}
