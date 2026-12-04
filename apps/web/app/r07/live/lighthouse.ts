import { PublicKey, type Connection } from "@solana/web3.js";

export const lighthouseProgram = new PublicKey("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95");
const loader = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const programData = new PublicKey("CJ5WEjifs4d77pEA9DpewppByFjHcAkNv3YYSuSoDk7c");
const authority = new PublicKey("W1ckNjLqZ2UoijogQj9rMCacdFtn6KJm3Caxs1oPgdx");
const deploymentSlot = 331168540n;
const elfLength = 424248;
const elfHash = "a89179ae024ac36aa5fc308251caa84cd0a3390ae66d8523514004a86d5148bb";

export const lighthouseAccounts = [lighthouseProgram, programData] as const;
export const guardAssertionLimit = 4;
// borsh-derive 0.10.3 uses variant positions, independent of Rust repr values.
const nonCpiLogs = new Set([0, 1, 2, 4, 5]);
const integerOperators = new Set([0, 1, 2, 3, 4, 5, 6, 7]);

// lighthouse-program 2.0.0, aea9d5a9197d1cec4c4a8da22442c1b73da1085a.
// Borsh AssertAccountInfo (5) or AssertAccountInfoMulti (6) with Lamports
// only. Each assertion is a tag (0), eight LE bytes and an IntegerOperator.
export function lamportAssertionCount(data: Uint8Array) {
  if (!nonCpiLogs.has(data[1])) return 0;
  const single = data[0] === 5;
  if (!single && data[0] !== 6) return 0;
  const count = single ? 1 : data[2];
  const start = single ? 2 : 3;
  if (count < 1 || count > guardAssertionLimit || data.length !== start + count * 10) return 0;
  for (let offset = start; offset < data.length; offset += 10) {
    if (data[offset] !== 0 || !integerOperators.has(data[offset + 9])) return 0;
  }
  return count;
}

export async function verifyLighthouseDeployment(connection: Connection, minContextSlot: number) {
  const { context, value: [program, deployment] } = await connection.getMultipleAccountsInfoAndContext(
    [lighthouseProgram, programData], { commitment: "confirmed", minContextSlot },
  );
  // UpgradeableLoaderState::Program and ProgramData bincode headers.
  if (context.slot < minContextSlot || !program?.executable || !deployment || deployment.executable ||
      !program.owner.equals(loader) || !deployment.owner.equals(loader) ||
      program.data.length !== 36 || program.data.readUInt32LE(0) !== 2 ||
      !program.data.subarray(4).equals(programData.toBuffer()) ||
      deployment.data.length !== 45 + elfLength || deployment.data.readUInt32LE(0) !== 3 ||
      deployment.data.readBigUInt64LE(4) !== deploymentSlot || deployment.data[12] !== 1 ||
      !deployment.data.subarray(13, 45).equals(authority.toBuffer())) return null;

  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(deployment.data.subarray(45)));
  return Buffer.from(digest).toString("hex") === elfHash ? context.slot : null;
}
