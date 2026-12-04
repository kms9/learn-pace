import { useEffect } from "react";
export function NetworkStatus({ change }: { change: (online: boolean) => void }) {
  useEffect(() => {
    const report = () => change(window.navigator.onLine);
    report();
    window.addEventListener("online", report);
    window.addEventListener("offline", report);
    return () => { window.removeEventListener("online", report); window.removeEventListener("offline", report); };
  }, [change]);
  return null;
}
