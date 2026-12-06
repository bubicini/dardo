import { DotMatrix } from "../brand/dot-matrix";
import type { Navigate } from "../../navigation";
import { BoundedPayoff } from "./payoff";
import { Reservations } from "./reservations";
import { Admission } from "./admission";
import { Execution } from "./execution";
import { Disclosures } from "./disclosures";
import { jump } from "../../navigation";
import type { ReactNode } from "react";
export function Protocol({
  active,
  navigate,
  diagnostics,
  alpha = false,
}: {
  active: boolean;
  navigate: Navigate;
  diagnostics?: ReactNode;
  alpha?: boolean;
}) {
  return (
    <section
      id="risk"
      className={`view wide editorial-page protocol-page${active ? " show" : ""}`}
    >
      <div className="page-hero protocol-hero">
        <DotMatrix active={active} />
        <div className="eyebrow">THE PROTOCOL</div>
        <h1>
          Risk is part of
          <br />
          <span className="green">the design.</span>
        </h1>
        <p>{alpha?"Bounded positions. Reserved liquidity. Risk-aware leverage.":"Bounded positions. Isolated liquidity. Risk-aware leverage."}</p>
        <div className="row protocol-links">
          <a href="#payoff" onClick={jump} data-jump="payoff">
            Payoff ↓
          </a>
          <a href="#reserve" onClick={jump} data-jump="reserve">
            Reserves ↓
          </a>
          <a href="#adaptive" onClick={jump} data-jump="adaptive">
            Risk ↓
          </a>
          <a href="#execution" onClick={jump} data-jump="execution">
            Execution ↓
          </a>
        </div>
      </div>
      <BoundedPayoff alpha={alpha}/>
      <Reservations navigate={navigate} alpha={alpha}/>
      <Admission live={diagnostics !== undefined} alpha={alpha}/>
      <Execution live={diagnostics !== undefined} alpha={alpha}/>
      <Disclosures diagnostics={diagnostics} alpha={alpha}/>
      <div className="closing-cta">
        <DotMatrix active={active} variant="cta" />
        <h2>Trade the long tail.</h2>
        <button
          data-go="trade"
          onClick={() => navigate("trade")}
          className="primary"
        >
          Launch app ↗
        </button>
      </div>
    </section>
  );
}
