import LocalInspector from "./inspect/page";
import { LiveShell } from "./r07/live-shell";
import { hybridMarketMints, hybridExecutionEnabled } from "./api/hybrid/config";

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
  if (process.env.DARDO_LOCAL_READS === "1")
    return <LocalInspector searchParams={searchParams} />;
  return <LiveShell hybridMints={hybridMarketMints()} hybridExecution={hybridExecutionEnabled()} />;
}
