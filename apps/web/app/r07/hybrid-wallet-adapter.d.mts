import type { WalletSession } from "./live/wallet-provider";
export function revokeHybridWalletSession(owner:string,fetcher?:typeof fetch):Promise<void>;
export function createHybridWalletAdapter(options: { session: WalletSession; assertCurrent: (session: WalletSession) => void; origin: string; fetcher?: typeof fetch; now?: () => number; allowExecution?: boolean; resumeSession?: boolean }): {
  authenticate(): Promise<{ owner: string; expiresAt: number }>;
  signWire(wire: string): Promise<string>;
  logout(): Promise<void>;
  invalidate(): void;
};
