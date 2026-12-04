import {
  ComputeBudgetProgram, Message, PACKET_DATA_SIZE, PublicKey, Transaction, VersionedTransaction,
  type Connection,
} from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { guardAssertionLimit, lamportAssertionCount, lighthouseProgram } from "./lighthouse.ts";

export class ReviewError extends Error {}
export class WalletSignatureError extends Error {}

export const computeLimit = 180_000;
export const priorityPrice = 0;
const maximumPriorityPrice = 100_000n;
const baseFee = 5_000n;
const priorityFee = (units: number, microLamports: bigint) => (BigInt(units) * microLamports + 999_999n) / 1_000_000n;
export const maximumNetworkFee = baseFee + priorityFee(computeLimit, maximumPriorityPrice);
const lighthouse = lighthouseProgram.toBase58();
const computeBudget = ComputeBudgetProgram.programId.toBase58();

export function withReviewedBudget(transaction: Transaction) {
  transaction.instructions.unshift(
    ComputeBudgetProgram.setComputeUnitLimit({ units: computeLimit }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityPrice }),
  );
  unsignedWire(transaction);
  return transaction;
}

export function unsignedWire(transaction: Transaction) {
  const wire = new VersionedTransaction(transaction.compileMessage());
  if (wire.serialize().byteLength > PACKET_DATA_SIZE) throw new ReviewError("The transaction exceeds Solana's packet limit.");
  return wire;
}

export async function messageFee(connection: Connection, message: Message) {
  const { value } = await connection.getFeeForMessage(message, "confirmed");
  if (value === null || !Number.isSafeInteger(value) || value <= 0) throw new ReviewError("The network fee could not be verified.");
  return BigInt(value);
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

function keys(message: Message) {
  return new Map(message.accountKeys.map((key, index) => [
    key.toBase58(), { signer: message.isAccountSigner(index), writable: message.isAccountWritable(index) },
  ]));
}

function instructions(message: Message) {
  return message.instructions.map(ix => ({
    program: message.accountKeys[ix.programIdIndex].toBase58(),
    accounts: ix.accounts.map(index => message.accountKeys[index].toBase58()),
    data: ix.data,
  }));
}

type Instruction = ReturnType<typeof instructions>[number];

function sameInstruction(a: Instruction, b: Instruction) {
  return a.program === b.program && a.data === b.data && a.accounts.length === b.accounts.length &&
    a.accounts.every((account, index) => account === b.accounts[index]);
}

function mismatch(category: string) {
  return new WalletSignatureError(
    `Wallet returned a different or invalid transaction (${category}). Review again and report this category if it persists.`,
  );
}

function validateChanges(original: Message, returned: Message, priceChanged: boolean, devnet: boolean) {
  if (!original.accountKeys[0].equals(returned.accountKeys[0])) throw mismatch("fee payer changed");
  if (original.recentBlockhash !== returned.recentBlockhash) throw mismatch("blockhash changed");
  const approved = keys(original);
  const actual = keys(returned);
  if (original.header.numRequiredSignatures !== returned.header.numRequiredSignatures ||
      [...approved].some(([key, privileges]) => privileges.signer && !actual.get(key)?.signer)) {
    throw mismatch("signer set changed");
  }

  const before = instructions(original);
  const after = instructions(returned);
  const oldBudget = before.filter(ix => ix.program === computeBudget);
  const newBudget = after.filter(ix => ix.program === computeBudget);
  if (!devnet && (oldBudget.length !== newBudget.length || oldBudget.some((ix, index) => !sameInstruction(ix, newBudget[index])))) {
    throw mismatch("compute budget changed");
  }
  const extras = after.slice(before.length);
  if ([...approved].some(([key, old]) => {
    const next = actual.get(key);
    return !next || old.writable !== next.writable || old.signer !== next.signer;
  }) || [...actual].some(([key, next]) => !approved.has(key) &&
      (key !== lighthouse || next.writable || next.signer || !extras.some(ix => ix.program === key)))) {
    throw mismatch("account keys or privileges changed");
  }
  // Both Devnet prefixes were validated. Only the price data may differ.
  if (before.some((ix, index) => !(priceChanged && index === 1) && (!after[index] || !sameInstruction(ix, after[index])))) {
    throw mismatch("reviewed instruction program, order, data, or accounts changed");
  }
  if (extras.length && extras.every(ix => ix.program === lighthouse)) {
    if (!devnet) throw mismatch("Lighthouse deployment is unverified for this network");
    if (extras.length > guardAssertionLimit || before.some(ix => ix.program === lighthouse)) {
      throw mismatch("unsupported Lighthouse guard count");
    }
    const programs = new Set(before.map(ix => ix.program));
    const seen = new Set<string>();
    let assertions = 0;
    for (const [index, ix] of extras.entries()) {
      if (ix.accounts.length !== 1 || !approved.has(ix.accounts[0]) || programs.has(ix.accounts[0])) {
        throw mismatch("unsupported Lighthouse guard accounts");
      }
      const { data } = returned.compiledInstructions[before.length + index];
      const count = lamportAssertionCount(data);
      if (!count) throw mismatch("unsupported Lighthouse assertion variant or encoding");
      assertions += count;
      const start = data[0] === 5 ? 2 : 3;
      for (let offset = start; offset < data.length; offset += 10) {
        const id = `${ix.accounts[0]}:${data.subarray(offset, offset + 10).join(",")}`;
        if (seen.has(id)) throw mismatch("duplicate Lighthouse assertion");
        seen.add(id);
      }
    }
    if (assertions > guardAssertionLimit) throw mismatch("unsupported Lighthouse assertion count");
    return before.length;
  }
  if (extras.length) throw mismatch("unexpected extra instructions");
  if (priceChanged && original.accountKeys.every((key, index) => key.equals(returned.accountKeys[index]))) return;
  throw mismatch("unexplained legacy message change");
}

export function decodeLegacyPacket(wire: Uint8Array) {
  if (!(wire instanceof Uint8Array) || !wire.length || wire.length > PACKET_DATA_SIZE) {
    throw new WalletSignatureError("Wallet returned an invalid transaction size.");
  }
  let transaction: VersionedTransaction;
  try {
    transaction = VersionedTransaction.deserialize(wire);
  } catch {
    throw new WalletSignatureError("Wallet returned undecodable transaction bytes.");
  }
  const message = transaction.message;
  if (message.version !== "legacy") throw new WalletSignatureError("Wallet returned an unsupported transaction version.");
  try {
    const { numRequiredSignatures, numReadonlySignedAccounts, numReadonlyUnsignedAccounts } = message.header;
    if (!numRequiredSignatures || numReadonlySignedAccounts >= numRequiredSignatures ||
        numReadonlyUnsignedAccounts > message.accountKeys.length - numRequiredSignatures ||
        keys(message).size !== message.accountKeys.length ||
        message.instructions.some(ix => !message.accountKeys[ix.programIdIndex] ||
          ix.accounts.some(index => !message.accountKeys[index])) ||
        !sameBytes(wire, transaction.serialize())) {
      throw new Error("Malformed legacy wire");
    }
  } catch {
    throw new WalletSignatureError("Wallet returned noncanonical legacy transaction bytes.");
  }
  return { transaction, message };
}

function verifiesOwner(transaction: VersionedTransaction, message: Message, owner: PublicKey) {
  return message.header.numRequiredSignatures === 1 && owner.equals(message.accountKeys[0]) &&
    ed25519.verify(transaction.signatures[0], message.serialize(), owner.toBytes(), { zip215: false });
}

export function verifyWalletWire(approved: Message, returned: Uint8Array, owner: PublicKey, devnet: boolean) {
  const wire = Uint8Array.from(returned);
  const { transaction, message } = decodeLegacyPacket(wire);
  const signature = transaction.signatures[0];
  if (!signature || !signature.some(Boolean)) throw new WalletSignatureError("Wallet returned a transaction with a missing signature.");
  const firstGuard = validateReviewedMessage(approved, message, devnet);
  if (!verifiesOwner(transaction, message, owner)) {
    throw new WalletSignatureError("Wallet returned a transaction with an invalid owner signature.");
  }
  return { transaction, message, signature, wire, firstGuard };
}

export function validateReviewedMessage(approved: Message, message: Message, devnet: boolean) {
  const priceChanged = devnet && devnetPrice(approved) !== devnetPrice(message);
  return sameBytes(approved.serialize(), message.serialize()) ? undefined : validateChanges(approved, message, priceChanged, devnet);
}

function budgetEntries(message: Message) {
  return message.compiledInstructions.flatMap(({ programIdIndex, accountKeyIndexes, data }, position) => {
    if (!message.accountKeys[programIdIndex].equals(ComputeBudgetProgram.programId)) return [];
    const opcode = data[0];
    const bytes = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const emptyAccounts = accountKeyIndexes.length === 0;
    const limit = opcode === 2 && emptyAccounts && data.length === 5 ? bytes.getUint32(1, true) : null;
    const price = opcode === 3 && emptyAccounts && data.length === 9 ? bytes.getBigUint64(1, true) : null;
    const label = limit !== null ? `limit ${limit} CU` :
      price !== null ? `price ${price} µlamports/CU` :
        opcode === 2 || opcode === 3 ? `malformed opcode ${opcode}` : `unsupported opcode ${opcode ?? "empty"}`;
    return [{ position, opcode, label, limit, price }];
  });
}

type BudgetEntry = ReturnType<typeof budgetEntries>[number];

function budgetPair(entries: BudgetEntry[]) {
  const limit = entries.find(entry => entry.limit !== null)?.limit;
  const price = entries.find(entry => entry.price !== null)?.price;
  return entries.length === 2 && limit != null && price != null ? { limit, price } : null;
}

function devnetPrice(message: Message) {
  const entries = budgetEntries(message);
  const pair = budgetPair(entries);
  if (entries[0]?.position !== 0 || entries[1]?.position !== 1 || entries[0].limit === null ||
      pair?.limit !== computeLimit || pair.price > maximumPriorityPrice) {
    throw mismatch("compute budget changed");
  }
  return pair.price;
}

export async function verifiedDevnetFee(connection: Connection, message: Message) {
  if (message.header.numRequiredSignatures !== 1) throw new ReviewError("The network fee requires one reviewed signer.");
  const expected = baseFee + priorityFee(computeLimit, devnetPrice(message));
  const quoted = await messageFee(connection, message);
  if (quoted !== expected) throw new ReviewError("Final network costs changed. The RPC fee did not match the reviewed fee policy.");
  return quoted;
}

function budgetText(entries: BudgetEntry[]) {
  const pair = budgetPair(entries);
  const priority = pair ? `${priorityFee(pair.limit, pair.price)} lamports` : "unavailable";
  const listed = entries.slice(0, 6).map(entry => `#${entry.position + 1} ${entry.label}`);
  if (entries.length > listed.length) listed.push("…");
  return `${entries.length} instructions [${listed.join(", ")}] with calculated priority ${priority}`;
}

function budgetChanges(before: BudgetEntry[], after: BudgetEntry[]) {
  const unmatched = [...after];
  let moved = 0, replaced = 0, removed = 0;
  for (const entry of before) {
    const match = unmatched.findIndex(next => next.opcode === entry.opcode && next.label === entry.label);
    if (match !== -1) {
      if (unmatched.splice(match, 1)[0].position !== entry.position) moved++;
      continue;
    }
    const replacement = unmatched.findIndex(next => next.opcode === entry.opcode);
    if (replacement === -1) removed++;
    else {
      if (unmatched.splice(replacement, 1)[0].position !== entry.position) moved++;
      replaced++;
    }
  }
  return `${unmatched.length} added, ${removed} removed, ${replaced} replaced, ${moved} moved`;
}

function onlyBudgetChanged(original: Message, returned: Message) {
  if (original.recentBlockhash !== returned.recentBlockhash) return false;
  const approved = keys(original);
  const actual = keys(returned);
  if (approved.size !== actual.size || [...approved].some(([key, privileges]) => {
    const next = actual.get(key);
    return !next || privileges.signer !== next.signer || privileges.writable !== next.writable;
  })) return false;
  const before = instructions(original).filter(ix => ix.program !== computeBudget);
  const after = instructions(returned).filter(ix => ix.program !== computeBudget);
  return before.length === after.length && before.every((ix, index) => sameInstruction(ix, after[index]));
}

// A diagnostic never returns a packet. Even a policy-valid signature is discarded.
export async function diagnoseBudgetReturn(
  connection: Connection, approved: Message, returned: Uint8Array, owner: PublicKey,
): Promise<never> {
  const before = budgetEntries(approved);
  const prefix = `Compute Budget diagnostic only. Nothing submitted by Dardo. Reviewed ${budgetText(before)}.`;
  let category = "Message passed the verifier";
  let accepted = false;
  try {
    verifyWalletWire(approved, returned, owner, true);
    accepted = true;
  } catch (error) {
    if (!(error instanceof WalletSignatureError)) throw error;
    category = error.message.replace(/ Review again and report this category if it persists\.$/, "");
  }

  let packet: ReturnType<typeof decodeLegacyPacket>;
  try {
    packet = decodeLegacyPacket(returned);
  } catch (error) {
    if (!(error instanceof WalletSignatureError)) throw error;
    throw new WalletSignatureError(`${prefix} ${error.message}`);
  }
  const { transaction, message } = packet;
  const after = budgetEntries(message);
  const guards = message.compiledInstructions.filter(ix => message.accountKeys[ix.programIdIndex].equals(lighthouseProgram));
  const assertions = guards.reduce((count, ix) => count + lamportAssertionCount(ix.data), 0);
  let fee = "unavailable";
  // Query only known layouts. Send the message to the existing RPC without a signature.
  if (accepted || (budgetPair(after) && verifiesOwner(transaction, message, owner) && onlyBudgetChanged(approved, message))) {
    try {
      fee = `${await messageFee(connection, message)} lamports`;
    } catch {
      // Quotes can be unavailable if the rejected layout or blockhash is invalid.
    }
  }
  throw new WalletSignatureError(
    `${prefix} ${category.replace(/\.$/, "")}. Returned ${budgetText(after)}. ` +
    `Budget changes ${budgetChanges(before, after)}. RPC fee for returned message ${fee}. ` +
    `Lighthouse instructions ${guards.length}, decoded Lamports assertions ${assertions}.`,
  );
}
