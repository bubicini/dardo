import { PreviewShell } from "../r07/preview-shell";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Dardo — R07 sample preview",
  icons: { icon: "/r07/dardo-isotipo.svg" },
};

export default function PreviewPage() {
  return <PreviewShell />;
}
