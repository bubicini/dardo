import type { DialogContent } from "../components/layout/preview-dialog";
import type { useWalletSession } from "./use-wallet-session";
import { walletNames } from "./wallet-provider";

export function walletPicker(wallet: ReturnType<typeof useWalletSession>, close: () => void): DialogContent {
  const name = wallet.session?.wallet.name;
  const actions: NonNullable<DialogContent["actions"]>[number][] = walletNames.map(label => ({
    label,
    disabled: !wallet.available.includes(label) || label === name,
    run: () => { close(); void wallet.select(label); },
  }));
  if (name) actions.push({ label: `Disconnect ${name}`, run: () => { close(); void wallet.select(null); } });
  return {
    title: "Choose wallet",
    description: name ? `Connected with ${name}.` :
      wallet.available.length ? "Select a wallet to connect." : "Install Phantom or Solflare to continue.",
    actions,
  };
}
