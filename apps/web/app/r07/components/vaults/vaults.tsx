import { DotMatrix } from "../brand/dot-matrix";
import type { Navigate } from "../../navigation";
import type { PreviewVault } from "../../preview/fixtures";
import type { ReactNode } from "react";

export function Vaults({
  active,
  navigate,
  example,
  controls,
  marketLabel = "TROLL / SOL",
  status = "Locked",
  alpha = false,
}: {
  active: boolean;
  navigate: Navigate;
  example: PreviewVault;
  controls?: ReactNode;
  marketLabel?: string;
  status?: string;
  alpha?: boolean;
}) {
  return (
    <section
      id="vaults"
      className={`view wide editorial-page${controls ? " live-vaults" : ""}${active ? " show" : ""}`}
    >
      {controls ? <div className="vault-heading">
        <h1>Vaults</h1>
        <p>{alpha?"Virtual shared liquidity · no real LP deposits or withdrawals.":`Manage liquidity for ${marketLabel}.`}</p>
      </div> : <div className="page-hero">
        <DotMatrix active={active} />
        <div className="eyebrow">LIQUIDITY</div>
        <h1>
          Liquidity with <span className="green">boundaries.</span>
        </h1>
        <p>Separate SOL liquidity for every market.</p>
      </div>}
      <div className="vault-layout">
        <section className="vault-ledger">
          <div className="section-line row between">
            <div>
              {!controls && <span className="index">EXAMPLE VAULT</span>}
              <h2>{example.market}</h2>
            </div>
            <span className="lock-label">{controls ? `● ${status}` : "● LP locked"}</span>
          </div>
          <div className="vault-total">
            <span className="label">{alpha?"Virtual LP capital":"Accounted LP capital"}</span>
            <b>
              {example.capital} <small>{example.capital === "—" ? "" : "SOL"}</small>
            </b>
          </div>
          <div className="allocation">
            <i style={{ width: example.allocationWidth }}></i>
          </div>
          <div className="allocation-labels">
            <div>
              <span className="green">●</span> Reserved{" "}
              <b>{example.reserved}</b>
            </div>
            <div>
              <span className="muted">●</span> Unreserved{" "}
              <b>{example.unreserved}</b>
            </div>
          </div>
          <div className="vault-facts">
            <div>
              <span>Reserved utilization</span>
              <b>{example.utilization}</b>
            </div>
            {!controls && <div>
              <span>LP deposits / withdrawals</span>
              <b className="amber">{status}</b>
            </div>}
            <div>
              <span>Withdrawable LP capital</span>
              <b>{example.withdrawable}</b>
            </div>
          </div>
          {controls ?? <div className="row">
            <button disabled>Deposit liquidity</button>
            <button disabled>Withdraw liquidity</button>
          </div>}
          <p className="footnote">
            {alpha?"All balances and reserves are simulated. Deposits and withdrawals are disabled.":"LP entry and exit are unavailable while positions remain open. Unreserved capital is not withdrawable capital."}
          </p>
        </section>
        {controls ? <aside className="vault-explainer vault-risk-note">
          <h2>Liquidity risk</h2>
          <p>{alpha?"The Alpha shares a virtual vault across scenarios. Each position reserves its bounded upside. No real assets are at risk here.":"LP capital backs trader profits in this market. Deposits and withdrawals are available when all positions are closed."}</p>
          <button data-go="risk" onClick={() => navigate("risk")} className="text-button">Review risk →</button>
        </aside> : <section className="vault-explainer">
          <div className="eyebrow">THE CAPITAL MODEL</div>
          <h2>
            One market.
            <br />
            One isolated vault.
          </h2>
          <div className="vault-visual">
            <div className="vault-block">
              <div className="vault-symbol">
                <VaultIcon />
              </div>
              <div>
                <span className="label">Market A</span>
                <b>Isolated LP capital</b>
                <small>Only backs positions in this market</small>
              </div>
              <span className="vault-state">
                <i></i> Separate
              </span>
            </div>
            <div className="vault-block ghost">
              <div className="vault-symbol">
                <VaultIcon />
              </div>
              <div>
                <span className="label">Market B</span>
                <b>Independent SOL vault</b>
                <small>No shared exposure with Market A</small>
              </div>
              <span className="vault-state">
                <i></i> Separate
              </span>
            </div>
          </div>
          <p>
            LPs fund trader profits and receive trader losses. LP capital is at
            risk.
          </p>
          <button
            data-go="risk"
            onClick={() => navigate("risk")}
            className="text-button"
          >
            Understand reservations →
          </button>
        </section>}
      </div>
      {!controls && <div className="feature-band secondary">
        <div>
          <span className="index">ACCOUNTING</span>
          <b>Shares, not promises.</b>
          <p>LP shares track accounted capital. No guaranteed yield.</p>
        </div>
        <div>
          <span className="index">RESERVES</span>
          <b>Profit is backed.</b>
          <p>Maximum obligations are reserved before admission.</p>
        </div>
        <div>
          <span className="index">EXIT</span>
          <b>Flat-state liquidity.</b>
          <p>LP share changes require no open exposure.</p>
        </div>
      </div>}
    </section>
  );
}

function VaultIcon() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 10h24v14H4z M9 10V5h14v5 M13 15h6v5h-6z"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}
