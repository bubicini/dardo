"use client";

import { useEffect, useRef, useState } from "react";
import { getWallets } from "@wallet-standard/app";
import {
  getProviders, selectedAccount, walletError,
  type Provider, type SigningChain, type WalletName, type WalletSession,
} from "./wallet-provider";

async function walletDeadline<T>(request: Promise<T>, ms: number, message: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    })]);
  } finally { clearTimeout(timer); }
}

export function useWalletSession(chain: SigningChain, invalidate: () => void, verify?: () => Promise<void>, onSessionEnd?: (owner:string)=>void) {
  const [version, setVersion] = useState(0);
  const [session, setSession] = useState<WalletSession | null>(null);
  const [available, setAvailable] = useState<WalletName[]>([]);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<WalletSession | null>(null);
  const epoch = useRef(0);
  const connection = useRef<{ wallet: Provider; token: object; unsubscribe: () => void } | null>(null);
  const transition = useRef<object | null>(null);
  const restoreAttempted=useRef(false);
  const preferenceKey=`dardo:wallet-preference:${chain}`;
  function remember(name:WalletName|null){try{if(name)localStorage.setItem(preferenceKey,name);else localStorage.removeItem(preferenceKey);}catch{}}

  function replace(wallet: Provider | null, account?: WalletSession["account"]) {
    const old=current.current;
    const sameList=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every(x=>b.includes(x));
    if(old&&wallet===old.wallet&&account&&old.owner===account.address&&sameList(old.account.chains,account.chains)&&sameList(old.account.features,account.features)){
      // Wallet Standard may announce equivalent accounts repeatedly. Preserve
      // the owner session while using the current account object for signing.
      old.account=account;return;
    }
    if(old)onSessionEnd?.(old.owner);
    epoch.current++;
    setVersion(epoch.current);
    current.current = wallet && account ? { wallet, account, owner: account.address } : null;
    invalidate();
    setSession(current.current);
  }

  useEffect(() => {
    const registry = getWallets();
    function update() {
      const providers = getProviders();
      setAvailable(providers.map(wallet => wallet.name));
      const active = connection.current;
      if (active && !providers.includes(active.wallet)) {
        active.unsubscribe();
        connection.current = null;
        replace(null);
        remember(null);setError(`${active.wallet.name} disconnected.`);
      }
      if(!restoreAttempted.current&&!connection.current&&!transition.current){
        let saved:string|null=null;try{saved=localStorage.getItem(preferenceKey);}catch{}
        const candidate=providers.find(p=>p.name===saved&&selectedAccount(p,chain));
        if(candidate){restoreAttempted.current=true;void select(candidate.name,true);}
      }
    }
    const registered = registry.on("register", update);
    const unregistered = registry.on("unregister", update);
    update();
    return () => {
      registered();
      unregistered();
      connection.current?.unsubscribe();
      connection.current = null;
      current.current = null;
      transition.current = null;
    };
  }, []);

  async function select(name: WalletName | null, restoring=false) {
    if (transition.current) return;
    const next = name ? getProviders().find(wallet => wallet.name === name) : undefined;
    if (name && !next) {
      setError(`${name} is unavailable.`);
      return;
    }
    const previous = connection.current;
    if (next && current.current?.wallet === next) {
      setError("");
      return;
    }
    if(!restoring){restoreAttempted.current=true;remember(null);}
    const token = {};
    transition.current = token;
    setSwitching(true);
    setError("");
    previous?.unsubscribe();
    connection.current = null;
    replace(null);
    try {
      const disconnect = previous?.wallet.features["standard:disconnect"]?.disconnect();
      if (disconnect) await walletDeadline(disconnect, 8000, "Disconnect timed out. You can choose a wallet again.");
    } catch (error) {
      if (transition.current === token) {
        setError(walletError(error, previous!.wallet.name, "Could not disconnect."));
        transition.current = null;
        setSwitching(false);
      }
      return;
    }
    try {
      if (!next || transition.current !== token) return;
      await verify?.();
      if (transition.current !== token) return;
      const existing=restoring?selectedAccount(next,chain):null;
      if(restoring&&!existing)return;
      const result = existing?{accounts:[existing]}:await walletDeadline(next.features["standard:connect"].connect({ silent: false }), 45_000,
        "Connection timed out. Close the wallet prompt and try again.");
      if (transition.current !== token) return;
      if (!getProviders().includes(next)) throw new Error("The wallet is unavailable.");
      const account = selectedAccount(next, chain);
      if (!account || account.address !== result.accounts[0]?.address) {
        throw new Error("The connected account could not be verified for signing.");
      }
      const unsubscribe = next.features["standard:events"].on("change", ({ accounts, chains, features }) => {
        if (connection.current?.token !== token || (!accounts && !chains && !features)) return;
        try {
          const updated = getProviders().includes(next) && selectedAccount(next, chain, accounts);
          if (updated) {
            replace(next, updated);
            setError("");
            return;
          }
        } catch {
          // A malformed account event invalidates the session.
        }
        connection.current.unsubscribe();
        connection.current = null;
        replace(null);
        remember(null);setError(`${next.name} disconnected or changed its signing capabilities.`);
      });
      connection.current = { wallet: next, token, unsubscribe };
      replace(next, account);remember(next.name);
    } catch (error) {
      if (next && transition.current === token) setError(walletError(error, next.name, "Could not connect."));
    } finally {
      if (transition.current === token) {
        transition.current = null;
        setSwitching(false);
      }
    }
  }

  function assertCurrent(expected: WalletSession) {
    if (current.current !== expected || !getProviders().includes(expected.wallet) ||
        selectedAccount(expected.wallet, chain)?.address !== expected.owner) {
      throw new Error("The wallet or account changed. Review a new transaction.");
    }
  }

  return { session, sessionRef: current, epoch, version, available, switching, error, select, assertCurrent };
}
