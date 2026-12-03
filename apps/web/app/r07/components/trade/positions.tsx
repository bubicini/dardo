import { useState, type ReactNode } from "react";

const tabs = ["positions", "history", "activity"] as const;

export function Positions({ live }: {
  live?: {
    rows: { id: string; market: string; side: string; size: string; entry: string; pnl: string;
      disabled: boolean; reason?: string; close: () => void }[];
    empty: string;
    activity?: ReactNode;
  };
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>("positions");
  const rows = tab === "positions" ? live?.rows ?? [] : [];
  return (
    <section className="panel">
      <div className="section-head row between">
        <div className="tabs" id="positionTabs">
          {tabs.map((id) => (
            <button
              key={id}
              className={id === tab ? "active" : undefined}
              data-pos={id}
              onClick={() => setTab(id)}
            >
              {id[0].toUpperCase() + id.slice(1)}
              {id === "positions" && (
                <>
                  {" "}
                  <span className="muted">{live ? live.rows.length || "" : 0}</span>
                </>
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Market</th>
              <th>Side</th>
              <th>Size</th>
              <th>Entry</th>
              <th>Unrealized PnL</th>
              <th>Action</th>
            </tr>
          </thead>
          {rows.length > 0 && (
            <tbody>
              {rows.map(row => (
                <tr key={row.id}>
                  <td>{row.market}</td><td>{row.side}</td><td>{row.size}</td>
                  <td>{row.entry}</td><td>{row.pnl}</td>
                  <td><button disabled={row.disabled} title={row.reason} onClick={row.close}>Review close</button></td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      {rows.length === 0 && <div className="empty" id="positionEmpty">
        {live ? (tab === "positions" ? <b>{live.empty}</b> :
          tab === "activity" && live.activity ? live.activity : <b>Transaction history unavailable</b>) : <>
        <b>{tab === "positions" ? "No open positions" : `No ${tab} yet`}</b>
        {tab === "positions"
          ? "Your confirmed positions will appear here."
          : "Confirmed transactions will appear here."}
        </>}
      </div>}
    </section>
  );
}
