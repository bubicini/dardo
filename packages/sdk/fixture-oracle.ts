import type { PublicKey, TransactionInstruction } from "@solana/web3.js";
import type { dardoInstructions } from "./instructions.ts";
import { replayPrices, type PriceObservation } from "./replay.ts";

/** Binds a replay producer to the fixture-only instruction for one market and signer. */
export function fixtureOracle(options: {
  client: ReturnType<typeof dardoInstructions>;
  market: PublicKey;
  authority: PublicKey;
  submitConfirmed: (instruction: TransactionInstruction, observation: PriceObservation) => Promise<void>;
}) {
  const { client, market, authority, submitConfirmed } = options;
  async function publish(observation: PriceObservation) {
    const instruction = await client.publishFixturePrice(market, authority, observation.sequence, observation.mark);
    await submitConfirmed(instruction, observation);
  }
  return { publish, replay: (scenario: unknown) => replayPrices(scenario, publish) };
}
