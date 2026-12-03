"use client";

import { useEffect, useState } from "react";
import { Header, Footer } from "./components/layout/chrome";
import {
  PreviewDialog,
  type DialogContent,
} from "./components/layout/preview-dialog";
import { Landing } from "./components/landing/landing";
import { Markets } from "./components/markets/markets";
import { Protocol } from "./components/protocol/protocol";
import { Trade } from "./components/trade/trade";
import { Vaults } from "./components/vaults/vaults";
import { type View, viewFromHash } from "./navigation";
import {
  previewAccount,
  previewDepth,
  previewMarkets,
  previewVault,
} from "./preview/fixtures";
import { useTradePreview } from "./preview/use-trade-preview";
import "./r07.css";

export function PreviewShell() {
  const [view, setView] = useState<View>("landing");
  const [dialog, setDialog] = useState<DialogContent | null>(null);
  const trade = useTradePreview(setDialog);

  useEffect(() => {
    function syncHash() {
      setView(viewFromHash(location.hash));
      const anchor = document.getElementById(location.hash.slice(1));
      if (anchor && !anchor.classList.contains("view")) {
        requestAnimationFrame(() => anchor.scrollIntoView());
      } else {
        window.scrollTo(0, 0);
      }
    }
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  function navigate(next: View) {
    setView(next);
    history.replaceState(null, "", `#${next}`);
    window.scrollTo(0, 0);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  }

  const trading = view === "trade";
  return (
    <div className="r07">
      <Header
        view={view}
        navigate={navigate}
        onWallet={() =>
          setDialog({
            title: "Wallet connection",
            description:
              "This interactive demo does not connect a wallet or request signatures.",
          })
        }
      />
      <main>
        <Trade
          active={trading}
          openInterest={previewAccount.openInterest}
          health={previewAccount.health}
          picker={{
            active: trading,
            market: trade.market,
            markets: previewMarkets,
            onSelect: trade.selectMarket,
          }}
          chart={{
            active: trading,
            market: trade.market,
            candles: trade.candles,
            depthRows: previewDepth,
            onRisk: () => navigate("risk"),
          }}
          ticket={trade.ticket}
        />
        <Landing active={view === "landing"} navigate={navigate} />
        <Markets
          active={view === "markets"}
          navigate={navigate}
          markets={previewMarkets}
          onTrade={(symbol) => {
            trade.selectMarket(symbol);
            navigate("trade");
          }}
        />
        <Vaults
          active={view === "vaults"}
          navigate={navigate}
          example={previewVault}
        />
        <Protocol active={view === "risk"} navigate={navigate} />
      </main>
      <Footer navigate={navigate} />
      <PreviewDialog content={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
