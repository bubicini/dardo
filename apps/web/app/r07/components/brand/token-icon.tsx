import type { PreviewMarket } from "../../preview/fixtures";

export function TokenIcon({
  market,
  id,
}: {
  market: PreviewMarket;
  id?: string;
}) {
  return (
    <span id={id} className={`token ${market.color}`}>
      {/* Exact embedded sample illustration from the approved R07 prototype. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {market.icon ? <img
        src={`/r07/${market.icon}.svg`}
        alt=""
        width={34}
        height={34}
      /> : <span aria-hidden="true">{market.symbol[0]}</span>}
    </span>
  );
}
