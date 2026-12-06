import { AlphaShell } from "./r07/alpha/alpha-shell";
import LocalInspector from "./inspect/private-page";
import { LiveShell } from "./r07/live-shell";
import { hybridMarketMints, hybridExecutionEnabled, hybridConfigStatus } from "./api/hybrid/config";

export const metadata = {
  title: "Dardo — Trade the long tail",
  icons: { icon: "/r07/dardo-isotipo.svg" },
};
export const dynamic = "force-dynamic";

export default function Home({
  searchParams,
}: {
  searchParams: Promise<{ market?: string; owner?: string }>;
}) {
  if (process.env.DARDO_HACKATHON_ALPHA !== "0") return <AlphaShell />;
  if (process.env.DARDO_LOCAL_READS === "1")
    return <LocalInspector searchParams={searchParams} />;
  const hybridMints=hybridMarketMints();
  const hybridOnly=process.env.DARDO_HYBRID_ONLY==="1";
  if(hybridOnly && hybridMints.length===0){
    return <main style={{background:"#060607",color:"#f5f5f5",minHeight:"100vh",padding:"48px",fontFamily:"sans-serif"}}><h1>Dardo · Private Devnet</h1><p>Hybrid configuration unavailable. Trading remains disabled.</p><p>Diagnostic: {hybridConfigStatus()}</p></main>;
  }
  return <LiveShell hybridMints={hybridMints} hybridExecution={hybridExecutionEnabled()} hybridOnly={hybridOnly} />;
}
