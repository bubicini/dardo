import { DotMatrix } from "../brand/dot-matrix";
import type { Navigate } from "../../navigation";
export function Landing({
  active,
  navigate,
  live = false,
  hybrid = false,
  alpha = false,
}: {
  active: boolean;
  navigate: Navigate;
  live?: boolean;
  hybrid?: boolean;
  alpha?: boolean;
}) {
  return (
    <section id="landing" className={`view${active ? " show" : ""}`}>
      <div className="hero r4hero">
        <DotMatrix active={active} variant="hero" />
        <div className="hero-copy">
          <div className="eyebrow">
            <i className="dot"></i> THE LONG TAIL / BUILT ON SOLANA
          </div>
          <h1>
            Trade memecoin
            <br />
            perps with
            <br />
            <span className="green">bounded risk.</span>
          </h1>
          <p>{alpha ? "Explore Long and Short positions up to 100× in the interactive Alpha." : live ? (hybrid ? "Go long or short. Up to 100× on Devnet, subject to risk and admission." : "Go long or short. Up to 10× on Devnet, subject to admission.") : "Go long or short. Built for up to 100× leverage."}</p>
          <div className="row hero-actions">
            <button
              className="primary"
              data-go="trade"
              onClick={() => navigate("trade")}
            >
              Launch app <span>↗</span>
            </button>
            <button
              className="text-button"
              data-go="risk"
              onClick={() => navigate("risk")}
            >
              How it works <span>→</span>
            </button>
          </div>
        </div>
        <div className="hero-annotation">
          <span>PRECISION IN MOTION</span>
          <b>Exposure, defined at entry.</b>
          <small>Isolated liquidity. Adaptive leverage.</small>
        </div>
      </div>
      <div className="feature-band">
        <div>
          <span className="index">EXPOSURE</span>
          <b>Long or short.</b>
          <p>Native SOL margin. One trading terminal.</p>
        </div>
        <div>
          <span className="index">RISK</span>
          <b>Know your limits.</b>
          <p>Bounded position PnL and reserved upside.</p>
        </div>
        <div>
          <span className="index">MARKETS</span>
          <b>Leverage adapts.</b>
          <p>Market depth and risk decide what is available.</p>
        </div>
      </div>
      <div className="landing-editorial editorial-grid">
        <DotMatrix active={active} />
        <div>
          <div className="eyebrow">THE DARDO DIFFERENCE</div>
          <h2>
            Degen speed.
            <br />
            <span className="green">Defined downside.</span>
          </h2>
          <p>{alpha ? "A prototype designed around funded profit reserves." : "Perps backed by real market liquidity."}</p>
          <button
            data-go="risk"
            onClick={() => navigate("risk")}
            className="text-button"
          >
            Explore the protocol →
          </button>
        </div>
        <div className="editorial-stat">
          <div className="index">POSITION-LEVEL RESERVATION</div>
          <div className="huge green">{alpha ? "100×" : "M × 4"}</div>
          <p>
            {alpha ? "Explore high-leverage positions with a finite profit reserve and explicit risk limits." : "Maximum gross profit reserved at entry under default terms. Subject to fees and market conditions."}
          </p>
          {!live && !alpha && <><div className="allocation">
            <i style={{ width: "33.33%" }}></i>
          </div>
          <div className="row between tiny muted">
            <span>Reserved</span>
            <span>Remaining LP capital</span>
          </div></>}
        </div>
      </div>
    </section>
  );
}
