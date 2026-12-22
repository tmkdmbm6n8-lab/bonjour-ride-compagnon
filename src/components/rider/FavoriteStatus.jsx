import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/archive-fetch";
import { watchRefresh } from "@/lib/live-refresh";

export const FAVORITE_TEXT = { available: "Disponible", busy: "En course", offline: "Hors ligne" };

/** État du chauffeur favori, relu toutes les 5 secondes tant que la page est visible. */
export function useFavoriteLive(driverId, near) {
  const [live, setLive] = useState(null);
  const lat = near?.lat, lng = near?.lng;
  useEffect(() => {
    if (!driverId) { setLive(null); return undefined; }
    return watchRefresh(async (isCurrent, signal) => {
      try {
        const res = await apiFetch(`/api/riders/me/favorite/location${Number.isFinite(lat) ? `?lat=${lat}&lng=${lng}` : ""}`, { signal });
        const data = await res.json();
        if (!isCurrent() || signal.aborted) return;
        setLive(res.ok && data.driverId === driverId ? data : { availability: "offline" });
      } catch { /* Coupure de réseau : on garde le dernier état connu. */ }
    }, 5000);
  }, [driverId, lat, lng]);
  return live;
}

export default function FavoriteStatus({ live }) {
  if (!live) return <span className="rp-status offline">Vérification…</span>;
  const state = FAVORITE_TEXT[live.availability] ? live.availability : "offline";
  return <span className={`rp-status ${state}`} role="status">{FAVORITE_TEXT[state]}{state === "available" && live.etaMinutes != null ? ` · ${live.etaMinutes} min` : ""}</span>;
}
