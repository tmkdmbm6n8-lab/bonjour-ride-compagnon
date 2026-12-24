import { useEffect, useRef, useState } from "react";
import { Star, X } from "lucide-react";
import RideEnd from "@/components/ride/RideEnd";
import { apiFetch } from "@/lib/archive-fetch";
import "@/styles/ride-end.css";

/** À l'ouverture : la page de fin encore ouverte, ou un seul rappel pour noter la dernière course. Le serveur ne le redonne jamais. */
export default function RateReminder({ idle, onPage }) {
  const [ride, setRide] = useState(null), [open, setOpen] = useState(false);
  const asked = useRef(0), page = useRef(onPage);
  page.current = onPage;
  useEffect(() => {
    if (!idle) return;
    async function ask() {
      if (document.visibilityState !== "visible" || Date.now() - asked.current < 60000) return;
      asked.current = Date.now();
      try {
        const res = await apiFetch("/api/riders/me/rate-reminder", { method: "POST", body: "{}" });
        const data = res.ok ? await res.json() : {};
        if (data.page) page.current(data.page); else if (data.remind) setRide(data.remind);
      } catch { /* Sans réseau : pas de rappel. */ }
    }
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => document.removeEventListener("visibilitychange", ask);
  }, [idle]);
  useEffect(() => {
    if (!ride || open) return;
    const timer = setTimeout(() => setRide(null), 12000);
    return () => clearTimeout(timer);
  }, [ride, open]);
  if (!ride) return null;
  if (open) return <RideEnd remind ride={ride} onClose={() => { setOpen(false); setRide(null); }} />;
  return <div className="re-note" role="status">
    <button type="button" onClick={() => setOpen(true)}><span><Star size={20} /></span><span><b>Notez votre course</b><small>Avec {ride.driver?.name || "votre chauffeur"}, en un geste.</small></span></button>
    <button type="button" aria-label="Fermer" onClick={() => setRide(null)}><X size={18} /></button>
  </div>;
}
