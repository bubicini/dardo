import type { DialogContent } from "../components/layout/preview-dialog";
import type { useWalletSession } from "./use-wallet-session";
import { walletNames } from "./wallet-provider";

export function walletPicker(wallet: ReturnType<typeof useWalletSession>, close: () => void, network = "Devnet"): DialogContent {
  const name = wallet.session?.wallet.name;
  const actions: NonNullable<DialogContent["actions"]>[number][] = walletNames.map(label => ({
    label,
    icon: `/r07/wallet-${label.toLowerCase()}.svg`,
    note: label === name ? "Connected" : !wallet.available.includes(label) ? "Unavailable" : undefined,
    disabled: !wallet.available.includes(label) || label === name,
    run: () => { close(); void wallet.select(label); },
  }));
  if (name) actions.push({ label: `Disconnect ${name}`, run: () => { close(); void wallet.select(null); } });
  return {
    title: "Connect wallet",
    network,
    description: name ? `Connected with ${name}.` :
      wallet.available.length ? "Select a wallet to connect." : "Install Phantom or Solflare to continue.",
    actions,
  };
}
