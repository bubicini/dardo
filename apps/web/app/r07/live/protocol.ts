import type { Connection, PublicKey } from "@solana/web3.js";
import { readTerminal, type TerminalState } from "./state.ts";
import { planAction, prepareTransaction, type Action, type Plan } from "./transaction.ts";

interface TerminalProtocol {
  read(connection: Connection, owner: PublicKey | null, minContextSlot?: number, mint?: PublicKey): Promise<TerminalState>;
  review(connection: Connection, state: TerminalState, action: Action): Promise<Plan>;
  prepare(connection: Connection, plan: Plan, state: TerminalState): ReturnType<typeof prepareTransaction>;
}

// The production terminal is pinned to the deployed V1 implementation.
export const terminalProtocol: TerminalProtocol = {
  read: readTerminal,
  review: planAction,
  prepare: prepareTransaction,
};
