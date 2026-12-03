const { getTransactionDecoder } = require("@solana/kit");
const { PublicKey } = require("@solana/web3.js");
const { FeatureSet, LiteSVM } = require("litesvm");

const decoder = getTransactionDecoder();
const enableV3 = new PublicKey("5cC3foj77CWun58pC51ebHFUWavHWKarWyR5UUik7dnC");
const disableLegacyDeploy = new PublicKey("B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g");

function createSvm() {
  const features = FeatureSet.allEnabled();
  for (const key of [enableV3, disableLegacyDeploy]) {
    if (!features.isActive(key.toBytes())) throw new Error("LiteSVM lacks a required SBPF deployment feature");
  }
  const svm = new LiteSVM().withFeatureSet(features).withBuiltins();
  return {
    svm,
    addProgramFromFile: (key, path) => svm.addProgramFromFile(key.toBase58(), path),
    airdrop: (key, amount) => svm.airdrop(key.toBase58(), amount),
    getAccount(key) {
      const account = svm.getAccount(key.toBase58());
      if (!account.exists) return null;
      return { data: Buffer.from(account.data), owner: new PublicKey(account.programAddress),
        lamports: Number(account.lamports), executable: account.executable };
    },
    setAccount(key, account) {
      svm.setAccount({ address: key.toBase58(), programAddress: account.owner.toBase58(),
        data: account.data, executable: account.executable, lamports: BigInt(account.lamports), space: BigInt(account.data.length) });
    },
    latestBlockhash: () => svm.latestBlockhash(),
    expireBlockhash: () => svm.expireBlockhash(),
    getClock: () => svm.getClock(),
    setClock: clock => svm.setClock(clock),
    warpToSlot: slot => svm.warpToSlot(slot),
    minimumBalanceForRentExemption: bytes => svm.minimumBalanceForRentExemption(bytes),
    sendTransaction: tx => svm.sendTransaction(decoder.decode(tx.serialize())),
    simulateTransaction: tx => svm.simulateTransaction(decoder.decode(tx.serialize())),
  };
}

module.exports = { createSvm };
