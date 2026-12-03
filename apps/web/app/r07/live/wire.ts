import type { TerminalState } from "./state.ts";

export function encodeTerminal(state: TerminalState) {
  return JSON.stringify(state, (_key, value) => typeof value === "bigint" ? { integer: String(value) } : value);
}

export function decodeTerminal(body: string): TerminalState {
  return JSON.parse(body, (_key, value) => value && typeof value === "object" &&
    typeof value.integer === "string" ? BigInt(value.integer) : value);
}
