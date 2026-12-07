import { useEffect, useState } from "react";
import { type View, viewFromHash } from "./navigation";

export function useNavigation() {
  const [view, setView] = useState<View>("landing");
  const [navigationReady, setNavigationReady] = useState(false);

  useEffect(() => {
    function syncHash() {
      setView(viewFromHash(location.hash));
      setNavigationReady(true);
      const anchor = document.getElementById(location.hash.slice(1));
      if (anchor && !anchor.classList.contains("view")) {
        requestAnimationFrame(() => anchor.scrollIntoView());
      } else {
        window.scrollTo(0, 0);
      }
    }
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  function navigate(next: View) {
    setView(next);
    history.replaceState(null, "", `#${next === "vaults" ? "pool" : next}`);
    window.scrollTo(0, 0);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  }

  return { view, navigate, navigationReady };
}
