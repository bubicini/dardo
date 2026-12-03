import { useMemo, useState } from "react";
import type { DialogContent } from "../components/layout/preview-dialog";
import {
  previewAccount,
  previewCandles,
  previewMarkets,
  type PreviewMarket,
} from "./fixtures";
import { formatSol, maxPreviewMargin, previewQuote, type Side } from "./quote";

export function useTradePreview(showDialog: (content: DialogContent) => void) {
  const [market, setMarket] = useState(previewMarkets[0]);
  const [side, setSide] = useState<Side>("long");
  const [margin, setMargin] = useState("0.5");
  const [leverage, setLeverage] = useState(1);

  const candles = useMemo(() => previewCandles(market), [market]);
  const available = formatSol(previewAccount.margin);
  const quote = previewQuote(
    margin,
    previewAccount.margin,
    market.price,
    leverage,
    side,
  );

  function selectMarket(symbol: PreviewMarket["symbol"]) {
    const next = previewMarkets.find((item) => item.symbol === symbol);
    if (!next) return;
    setMarket(next);
    setLeverage((current) => Math.min(current, next.max));
  }

  function review() {
    if (quote.disabled) return;
    showDialog({
      title: quote.action,
      description: "Sample quote. No transaction will be sent.",
      rows: [
        ["Market", `${market.symbol} / SOL`],
        ["Margin", `${margin} SOL`],
        ["Leverage", `${leverage}×`],
        ["Position size", quote.notional],
        ["Maximum loss", quote.loss],
        ["Gross profit cap", quote.profit],
        ["Estimated KO", quote.liquidation],
        ["Profit cap price", quote.capPrice],
        ["Open / close fee", quote.fee],
        [
          "Risk note",
          "Loss includes opening fee, excludes network fees and rent. Gross profit before fees. KO settles at a valid mark; cap may be unreachable.",
        ],
      ],
    });
  }

  return {
    market,
    candles,
    selectMarket,
    ticket: {
      side,
      margin,
      available,
      leverage,
      limit: market.max,
      quote,
      onSide: setSide,
      onMargin: setMargin,
      onLeverage: setLeverage,
      onMax: () => setMargin(maxPreviewMargin(previewAccount.margin, leverage)),
      onReview: review,
    },
  };
}
