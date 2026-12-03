import { ComputeBudgetProgram, PublicKey, SystemProgram, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY,
  TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { LOADER } from "./upload-plan.mjs";

export function unsignedFinalization({ payer, program, buffer, authority, bytes, rent, blockhash }) {
  const [programData] = PublicKey.findProgramAddressSync([program.toBuffer()], LOADER);
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2);
  data.writeBigUInt64LE(BigInt(bytes), 4);
  const keys = [
    { pubkey: payer, isSigner: true, isWritable: true },
    { pubkey: programData, isSigner: false, isWritable: true },
    { pubkey: program, isSigner: false, isWritable: true },
    { pubkey: buffer, isSigner: false, isWritable: true },
    { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: authority, isSigner: true, isWritable: false },
  ];
  return new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: program, lamports: rent, space: 36, programId: LOADER }),
    new TransactionInstruction({ programId: LOADER, data, keys }),
  ] }).compileToLegacyMessage());
}
