import { useEffect, useId, useRef, useState } from "react";
import type { Navigate, View } from "../../navigation";

const links = [
  ["trade", "Trade"],
  ["markets", "Markets"],
  ["vaults", "Pool"],
  ["risk", "How it works"],
] as const;

export function Header({
  view,
  navigate,
  onWallet,
  wallet,
  onDisconnect,
  demo = false,
}: {
  view: View;
  navigate: Navigate;
  onWallet: () => void;
  wallet?: { owner: string | null; name?: string; busy: boolean; balance?: { compact: string; exact: string } | null; actionsDisabled?: boolean };
  onDisconnect?: () => void;
  demo?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const account = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const connected = Boolean(wallet?.owner);
  const address = wallet?.owner;
  useEffect(() => { setOpen(false); }, [address, view, wallet?.busy]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !account.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <header className="header">
      <a
        className="brand"
        href="#landing"
        aria-label="Dardo home"
        onClick={(event) => {
          event.preventDefault();
          navigate("landing");
        }}
      >
        {/* Exact R07 wordmark. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/r07/dardo-logotipo.png" alt="Dardo" />
      </a>
      <nav className="nav" aria-label="Main navigation">
        {links.map(([route, label]) => (
          <button
            key={route}
            data-view={route}
            className={route === view ? "active" : undefined}
            aria-current={route === view ? "page" : undefined}
            onClick={() => navigate(route)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="header-right">
        <span
          className={wallet||demo?"network-state devnet-state":"network-state"}
          title={demo ? "Simulation only; no on-chain transactions" : wallet ? "Solana Devnet" : "Offline design with sample data; no transactions"}
        >
          <i className="dot" /> {demo ? "Alpha" : wallet ? "Devnet" : "Sample data"}
        </span>
        <div className="wallet-account" ref={account} onBlur={event => {
          if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}>
          <button
            className={connected ? "primary wallet-account-trigger" : "primary"}
            id="connect"
            ref={trigger}
            type="button"
            title={demo ? "Join the Dardo waitlist" : address ?? (wallet ? "Choose a wallet on Devnet" : "Wallet connection is unavailable in the sample preview")}
            aria-label={connected ? `Wallet account · ${wallet?.name ?? "Connected"} · ${wallet?.balance?.exact ?? "Balance unavailable"}` : undefined}
            aria-haspopup={connected ? undefined : wallet ? "dialog" : undefined}
            aria-expanded={connected ? open : undefined}
            aria-controls={connected && open ? panelId : undefined}
            disabled={wallet?.busy}
            onClick={() => connected ? setOpen(value => !value) : onWallet()}
          >
            {connected ? <>
              <span className="wallet-account-balance">{wallet?.balance?.compact ?? "—"}</span>
              <svg className="wallet-solana-mark" aria-hidden="true" viewBox="0 0 397.7 311.7" fill="#060607"><path d="M64.6 237.9a13 13 0 0 1 9.2-3.8h317.4a6.5 6.5 0 0 1 4.6 11.1l-62.7 62.7a13 13 0 0 1-9.2 3.8H6.5a6.5 6.5 0 0 1-4.6-11.1zM64.6 3.8A13 13 0 0 1 73.8 0h317.4a6.5 6.5 0 0 1 4.6 11.1l-62.7 62.7a13 13 0 0 1-9.2 3.8H6.5a6.5 6.5 0 0 1-4.6-11.1zM333.1 120.1a13 13 0 0 0-9.2-3.8H6.5a6.5 6.5 0 0 0-4.6 11.1l62.7 62.7a13 13 0 0 0 9.2 3.8h317.4a6.5 6.5 0 0 0 4.6-11.1z"/></svg>
            </> : demo ? "Sign up" : "Connect wallet"}
          </button>
          {connected && open && address && <div className="wallet-account-menu" id={panelId} role="region" aria-label="Wallet account">
            <div className="wallet-account-info">
              <span className="wallet-account-name">{wallet?.name ?? "Connected wallet"} <span className="wallet-account-status"><i/> Connected</span></span>
              <span className="wallet-account-address" title={address}>{address.slice(0, 4)}…{address.slice(-4)}</span>
              <span className="wallet-account-label">Wallet balance</span>
              <b className="wallet-account-exact">{wallet?.balance?.exact ?? "Unavailable"}</b>
            </div>
            <button type="button" className="wallet-account-action" disabled={wallet?.actionsDisabled} onClick={() => { trigger.current?.focus(); setOpen(false); onWallet(); }}>Switch wallet</button>
            <button type="button" className="wallet-account-action wallet-account-disconnect" disabled={wallet?.actionsDisabled || !onDisconnect} onClick={() => { setOpen(false); onDisconnect?.(); trigger.current?.focus(); }}>
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none"><path d="M7 3H3.5v10H7m2-8 3 3-3 3m-3-3h6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round"/></svg>
              Disconnect
            </button>
          </div>}
        </div>
      </div>
    </header>
  );
}

export function Footer({ navigate }: { navigate: Navigate }) {
  return (
    <footer className="foot">
      <span>
        <span className="network-note">● &nbsp; Dardo · Built on Solana</span>
      </span>
      <span>
        <a
          href="#disclosures"
          onClick={(event) => {
            event.preventDefault();
            navigate("risk");
            requestAnimationFrame(()=>{
              const disclosure=document.getElementById("disclosures");
              if(disclosure instanceof HTMLDetailsElement)disclosure.open=true;
              disclosure?.scrollIntoView({block:"start"});
            });
          }}
        >
          Risk &amp; disclosures
        </a>
      </span>
    </footer>
  );
}
