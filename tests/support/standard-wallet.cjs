// Runs in the browser before the application. Private keys stay in Node.
function installStandardWallets({ owner, other = owner, names, binding, local = false }) {
  const mock = { connected: {}, connects: [], signs: [], disconnects: [] };
  window.terminalTest = mock;
  const signFeature = "solana:signTransaction";
  const icon = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>";
  const providers = names.map(name => {
    const listeners = new Set();
    const chains = local && name === "Phantom" ? ["solana:devnet", "solana:localnet"] : ["solana:devnet"];
    const makeAccount = ({ address, publicKey }) => ({
      address, publicKey: Uint8Array.from(publicKey), chains, features: [signFeature],
    });
    let account;
    let selected = owner;
    const change = next => {
      selected = next;
      account = next && makeAccount(next);
      for (const listener of listeners) listener({ accounts: wallet.accounts });
    };
    mock.connected[name] = {
      change: () => change(selected === owner ? other : owner),
      disconnect: () => change(null),
    };
    const wallet = {
      name, icon, chains, version: "1.0.0",
      get accounts() { return account ? [account] : []; },
      features: {
        "standard:connect": { version: "1.0.0", async connect({ silent }) {
          if (silent !== false) throw new Error("Expected explicit wallet consent");
          mock.connects.push(name);
          if (mock.rejectConnect) {
            mock.rejectConnect = false;
            throw Object.assign(new Error("User rejected"), { code: 4001 });
          }
          change(selected ?? owner);
          return { accounts: wallet.accounts };
        } },
        "standard:disconnect": { version: "1.0.0", async disconnect() {
          mock.disconnects.push(name);
          if (mock.holdDisconnect) await new Promise(resolve => { mock.releaseDisconnect = resolve; });
          change(null);
        } },
        "standard:events": { version: "1.0.0", on(event, listener) {
          if (event !== "change") throw new Error("Unexpected wallet event");
          listeners.add(listener);
          return () => listeners.delete(listener);
        } },
        [signFeature]: { version: "1.0.0", supportedTransactionVersions: ["legacy", 0], async signTransaction(...inputs) {
          const [input] = inputs;
          const expectedChain = local ? (name === "Phantom" ? "solana:localnet" : undefined) : "solana:devnet";
          if (inputs.length !== 1 || input.account !== account ||
              input.chain !== expectedChain || !(input.transaction instanceof Uint8Array)) {
            throw new Error("Unexpected Wallet Standard signing request");
          }
          mock.signs.push(name);
          if (mock.reject) {
            mock.reject = false;
            throw Object.assign(new Error("User rejected"), { code: 4001 });
          }
          const signed = await window[binding]([...input.transaction], input.account.address, mock.mutate);
          if (mock.changeOnSign) mock.connected[name].change();
          if (mock.holdSign) await new Promise(resolve => { mock.release = resolve; });
          return [{ signedTransaction: Uint8Array.from(signed) }];
        } },
      },
    };
    return wallet;
  });
  window.addEventListener("wallet-standard:app-ready", event => {
    const phantom = providers.filter(wallet => wallet.name === "Phantom");
    const solflare = providers.filter(wallet => wallet.name === "Solflare");
    event.detail.register(...phantom);
    if (solflare.length) {
      queueMicrotask(() => window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", {
        detail: api => api.register(...solflare),
      })));
    }
  });
  // An unrelated global must never be discovered or called.
  window.solana = { connect: () => { throw new Error("Unexpected global wallet use"); } };
}

function accountFixture(key) {
  return { address: key.toBase58(), publicKey: [...key.toBytes()] };
}

module.exports = { installStandardWallets, accountFixture };
