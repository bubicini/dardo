import {DotMatrix} from "../brand/dot-matrix";
import type {Navigate} from "../../navigation";
import {useStoryReveal} from "../story-reveal";
import {LeverageVisual,ProductVisual} from "../product-visual";
import {TokenScene,Waitlist} from "../alpha-editorial";
import type {PreviewMarket} from "../../preview/fixtures";
import "../product-story.css";

export function Landing({active,navigate,alpha=false,live=false,hybrid=false,markets=[]}:{active:boolean;navigate:Navigate;alpha?:boolean;live?:boolean;hybrid?:boolean;markets?:readonly PreviewMarket[]}){
 useStoryReveal("landing",active);
 return <section id="landing" className={`view product-story${active?" show":""}`}>
  <div className="hero r4hero d9-hero"><DotMatrix active={active} variant="hero"/><div className="hero-copy">
   <h1>Trade the<br/>long <span>tail.</span></h1><p>{alpha?"Perpetuals for emerging assets on Solana. Adaptive risk. Hybrid liquidity. Both directions.":"Long or short the memecoins you follow."}</p>
   <div className="d9-actions"><button className="d9-primary" onClick={()=>navigate("trade")}>{alpha?"Try Alpha":"Launch app"} <span>↗</span></button><button className="d9-quiet" onClick={()=>navigate("risk")}>How it works <span>→</span></button></div>
   {!alpha&&<small>{live?hybrid?"Private Devnet · Test SOL":"Devnet · Test SOL":"Sample preview"}</small>}
  </div></div>
  <div className="d9-wrap d10-landing">
   {alpha&&<section className="d10-story r17-discover-story" data-story-reveal=""><div className="d10-copy"><span className="d9-eyebrow">DISCOVER THE MARKETS</span><h2>The next<br/>move is yours.</h2><p>Discover long-tail assets on Solana through perpetuals. Long or short the tokens and communities you follow.</p><button className="d9-quiet" onClick={()=>navigate("markets")}>Discover markets ↗</button></div><TokenScene markets={markets} active={active} variant={1}/></section>}
   <section className="d10-story d10-leverage-story"><div className="d10-copy" data-story-reveal=""><span className="d9-eyebrow">LEVERAGE</span><h2>Up to<br/><strong className="d10-huge">100<span>×</span></strong></h2><p className="r25-leverage-copy">More exposure, within market and funded risk limits.</p></div><div className="d12-leverage-reveal" data-story-reveal=""><LeverageVisual/></div></section>
   <section className="d10-story d10-light-story" data-story-reveal=""><div className="d10-copy"><span className="d9-eyebrow">WALLET-FIRST</span><h2>One signature.<br/>No separate deposit.</h2><p>{alpha?"Validated in our private Devnet pilot. Try the flow in Alpha without a wallet.":"After authentication, review and sign your trade."}</p><button className="d9-dark-button" onClick={()=>navigate("trade")}>Explore the terminal ↗</button></div><ProductVisual kind="wallet" active={active} editorial={alpha}/></section>
   <section className="d10-story d10-stack-story d10-reverse" data-story-reveal=""><div className="d10-copy"><span className="d9-eyebrow">NATIVE INFRASTRUCTURE</span><h2>Built from<br/>the protocol <span className="r30-green">up.</span></h2><p>We built the infrastructure behind every trade: our oracle, indexer, keeper, execution gateway and adaptive risk engine. One on-chain protocol, designed to bring perpetuals to more markets.</p><button className="d9-quiet" onClick={()=>navigate("risk")}>How it works ↗</button></div><ProductVisual kind="stack" active={active} editorial={alpha}/></section>
   {alpha&&<section data-story-reveal=""><Waitlist/></section>}
  </div>
 </section>;
}
