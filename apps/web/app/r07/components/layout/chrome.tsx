import type { Navigate, View } from "../../navigation";

const links = [
  ["trade", "Trade"],
  ["markets", "Markets"],
  ["vaults", "Vaults"],
  ["risk", "How it works"],
] as const;

export function Header({
  view,
  navigate,
  onWallet,
  wallet,
}: {
  view: View;
  navigate: Navigate;
  onWallet: () => void;
  wallet?: { owner: string | null; name?: string; busy: boolean };
}) {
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
          className="network-state"
          title={wallet ? "Solana Devnet" : "Offline design with sample data; no transactions"}
        >
          <i className="dot" /> {wallet ? "Devnet" : "Sample data"}
        </span>
        <button
          className="primary"
          id="connect"
          title={wallet?.owner ?? (wallet ? "Choose a wallet on Devnet" : "Wallet connection is unavailable in the sample preview")}
          aria-haspopup={wallet ? "dialog" : undefined}
          disabled={wallet?.busy}
          onClick={onWallet}
        >
          {wallet?.name ?? "Connect wallet"}
        </button>
      </div>
    </header>
  );
}

export function Footer({ navigate }: { navigate: Navigate }) {
  return (
    <footer className="foot">
      <span>
        <span className="network-note">● &nbsp; Dardo · Built on Solana</span> ·
        SOL denomination
      </span>
      <span>
        <a
          href="#risk"
          onClick={(event) => {
            event.preventDefault();
            navigate("risk");
          }}
        >
          Risk &amp; disclosures
        </a>
      </span>
    </footer>
  );
}
