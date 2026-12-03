import { useState } from "react";

const tabs = ["positions", "history", "activity"] as const;

export function Positions() {
  const [tab, setTab] = useState<(typeof tabs)[number]>("positions");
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
                  <span className="muted">0</span>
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
        </table>
      </div>
      <div className="empty" id="positionEmpty">
        <b>{tab === "positions" ? "No open positions" : `No ${tab} yet`}</b>
        {tab === "positions"
          ? "Your confirmed positions will appear here."
          : "Confirmed transactions will appear here."}
      </div>
    </section>
  );
}
