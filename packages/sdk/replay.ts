import { PRICE_MAX } from "./quote.ts";

export type PriceObservation = Readonly<{ sequence: bigint; offsetSeconds: bigint; mark: bigint }>;

function decimal(value: unknown) {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,38})$/.test(value)) {
    throw new Error("Expected a decimal integer string");
  }
  return BigInt(value);
}

/** Validates the complete scenario before any oracle publication. */
export function parsePriceReplay(input: unknown): readonly PriceObservation[] {
  if (typeof input !== "object" || input === null || !("mode" in input) || input.mode !== "TEST FIXTURE"
      || !("prices" in input) || !Array.isArray(input.prices) || input.prices.length === 0) {
    throw new Error("Expected a labelled price fixture");
  }
  let previousOffset = -1n;
  return input.prices.map((row: unknown, index) => {
    if (typeof row !== "object" || row === null || !("sequence" in row)
        || !("offsetSeconds" in row) || !("mark" in row)) throw new Error("Invalid observation");
    const observation = {
      sequence: decimal(row.sequence), offsetSeconds: decimal(row.offsetSeconds), mark: decimal(row.mark),
    };
    if (observation.sequence !== BigInt(index + 1) || observation.offsetSeconds <= previousOffset
        || (index === 0 && observation.offsetSeconds !== 0n) || observation.mark < 1n || observation.mark > PRICE_MAX) {
      throw new Error("Replay observations are out of order or out of bounds");
    }
    previousOffset = observation.offsetSeconds;
    return Object.freeze(observation);
  });
}

/** A publisher drives the logical schedule and advances only after confirmation. */
export async function replayPrices(input: unknown, publish: (observation: PriceObservation) => Promise<void>) {
  for (const observation of parsePriceReplay(input)) await publish(observation);
}
