import { useEffect, useState } from "react";

/** Bandeau « Pas de connexion » : visible dès que l'iPhone perd le réseau, disparaît tout seul au retour. */
export default function NetworkBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <div
      role="status"
      style={{
        position: "fixed", left: 12, right: 12, top: "calc(env(safe-area-inset-top, 0px) + 8px)", zIndex: 2147482000,
        padding: "10px 14px", borderRadius: 12, background: "#7f1d1d", color: "#fff", fontSize: 14, fontWeight: 600,
        textAlign: "center", boxShadow: "0 6px 20px rgba(0,0,0,.4)", pointerEvents: "none",
      }}
    >
      Pas de connexion : votre position et les nouvelles courses sont en pause.
    </div>
  );
}
