import { PublicKey } from "@solana/web3.js";

export const SBPF_FEATURES = {
  enableV3: new PublicKey("5cC3foj77CWun58pC51ebHFUWavHWKarWyR5UUik7dnC"),
  disableLegacyDeploy: new PublicKey("B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g"),
};
const owner = new PublicKey("Feature111111111111111111111111111111111111");
export async function deploymentFeatures(connection) {
  const { context, value } = await connection.getMultipleAccountsInfoAndContext(Object.values(SBPF_FEATURES), "confirmed");
  return Object.fromEntries(Object.keys(SBPF_FEATURES).map((name, i) => {
    const account = value[i];
    if (!account?.owner.equals(owner) || account.data.length !== 9 || account.data[0] !== 1) {
      throw new Error("Required SBPF deployment feature is inactive");
    }
    const activationSlot = Number(account.data.readBigUInt64LE(1));
    if (!Number.isSafeInteger(activationSlot) || activationSlot > context.slot) {
      throw new Error("Invalid SBPF feature activation slot");
    }
    return [name, activationSlot];
  }));
}
