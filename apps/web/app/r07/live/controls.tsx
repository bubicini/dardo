import { useState } from "react";
import { amount, poolLocked, sol } from "./admission";
import type { TerminalState } from "./state";
import type { Action } from "./transaction";

type Controls = {
  state: TerminalState | null;
  disabled: boolean;
  review: (action: Action) => void;
};

export function MarginControls({ state, disabled, review }: Controls) {
  const [input, setInput] = useState("");
  const lamports = amount(input, "sol");
  const walletSol = state?.walletSol;
  const session = state?.session;
  return (
    <details>
      <summary>Margin &amp; session</summary>
      <div className="stack">
        <div className="row between"><span>Wallet SOL</span><b>{walletSol == null ? "—" : sol(walletSol)}</b></div>
        <div className="row between"><span>Locked margin</span><b>{state?.margin ? sol(state.margin.locked) : "—"}</b></div>
        {state?.margin ? <>
          <label htmlFor="custodyAmount">Margin amount in SOL</label>
          <input id="custodyAmount" inputMode="decimal" value={input}
            onChange={event => setInput(event.target.value)} />
          <div className="row">
            <button disabled={disabled || !lamports || walletSol == null || lamports >= walletSol}
              onClick={() => review({ kind: "depositMargin", amount: lamports })}>Deposit margin</button>
            <button disabled={disabled || !lamports || lamports > state.margin.free || !walletSol}
              onClick={() => review({ kind: "withdrawMargin", amount: lamports })}>Withdraw margin</button>
          </div>
        </> : <button disabled={disabled || !walletSol}
          onClick={() => review({ kind: "initializeMargin" })}>Initialize margin</button>}
        <p className="footnote">Session authorization is unavailable here. Trading uses your wallet signature.</p>
        {session && <div className="stack">
          <span>Delegate <b className="mono break">{session.delegate}</b></span>
          <span>Generation {String(session.generation)} · expires at slot {String(session.expires)}</span>
          <button disabled={disabled || !session.active || !walletSol}
            onClick={() => review({ kind: "revoke" })}>Revoke session</button>
        </div>}
      </div>
    </details>
  );
}

export function LpControls({ state, disabled, review }: Controls) {
  const [deposit, setDeposit] = useState("");
  const [withdraw, setWithdraw] = useState("");
  const lamports = amount(deposit, "sol");
  const shares = amount(withdraw, "shares");
  const walletSol = state?.walletSol;
  const blocked = disabled || !state || poolLocked(state);
  return (
    <div className="stack">
      <div className="row between"><span>Your LP shares</span><b>{state?.lpShares?.toString() ?? "—"}</b></div>
      <label htmlFor="depositLp">Deposit amount in SOL</label>
      <div className="row">
        <div className="lp-amount grow">
          <input id="depositLp" inputMode="decimal" placeholder="0.00" value={deposit}
            onChange={event => setDeposit(event.target.value)} />
          <span aria-hidden="true">SOL</span>
        </div>
        <button disabled={blocked || !lamports || walletSol == null || lamports >= walletSol}
          onClick={() => review({ kind: "depositLp", amount: lamports })}>Deposit liquidity</button>
      </div>
      <label htmlFor="withdrawLp">Shares to withdraw</label>
      <div className="row">
        <div className="lp-amount grow">
          <input id="withdrawLp" inputMode="numeric" placeholder="0" value={withdraw}
            onChange={event => setWithdraw(event.target.value)} />
          <span aria-hidden="true">shares</span>
        </div>
        <button disabled={blocked || !shares || shares > (state?.lpShares ?? 0n) || !walletSol}
          onClick={() => review({ kind: "withdrawLp", amount: shares })}>Withdraw liquidity</button>
      </div>
    </div>
  );
}
