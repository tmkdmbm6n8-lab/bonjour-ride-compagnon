import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CalendarDays, Clock, Navigation } from "lucide-react";
import DriverLayout from "@/components/DriverLayout";
import { apiFetch } from "@/lib/archive-fetch";
import { scheduleReminders } from "@/lib/native-device";
import MapView from "@/components/maps/MapView";
import Modal from "@/components/ui/Modal";
import { NAV_APPS, getNavApp, openNavigation, setNavApp } from "@/lib/navigation";
import "@/styles/rider-pages.css";
import "@/styles/driver-pages.css";

function DriverReservations() {
  const [items, setItems] = useState([]);
  const [canceled, setCanceled] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState("");
  const [choosing, setChoosing] = useState(false);
  async function cancel(id) {
    if (!window.confirm("Annuler cette réservation ? Elle sera proposée à un autre chauffeur.")) return;
    const response = await apiFetch("/api/drivers/me/accepted-reservations/cancel", {
      method: "POST",
      body: JSON.stringify({ id }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Annulation impossible");
      return;
    }
    setItems((current) => current.filter((item) => item.id !== id));
  }
  async function dismiss() {
    const ids = canceled.map((item) => item.id);
    setCanceled([]);
    // Non enregistré : la liste revient toute seule à la prochaine lecture.
    await apiFetch("/api/drivers/me/accepted-reservations/seen", { method: "POST", body: JSON.stringify({ ids }) }).catch(() => {});
  }
  async function acceptChange(id) {
    try {
      const response = await apiFetch("/api/drivers/me/accepted-reservations/confirm-change", {
        method: "POST",
        body: JSON.stringify({ id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Confirmation impossible");
      setItems((current) => current.map((item) => (item.id === id ? { ...item, status: "confirmed" } : item)));
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await apiFetch("/api/drivers/me/accepted-reservations");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Chargement impossible");
        if (active) {
          setItems(data.reservations || []);
          setCanceled(data.canceled || []);
          setError("");
          // Rappel sur l'iPhone 30 minutes avant chaque réservation acceptée.
          scheduleReminders((data.reservations || [])
            .filter((r) => r.scheduled_at && r.status !== "cancelled")
            .map((r) => ({
              id: `resa-${r.id}`,
              title: "Réservation dans 30 minutes",
              body: r.pickup?.address ? `Départ : ${r.pickup.address}` : "Préparez-vous pour votre réservation.",
              at: new Date(r.scheduled_at).getTime() - 30 * 60 * 1000,
            })));
        }
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    const timer = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  const sorted = [...items].sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
  const next = sorted.find((item) => item.id === picked) || sorted[0];
  const later = sorted.filter((item) => item !== next);
  const toConfirm = next?.status === "modified_pending";
  function openRoute() {
    const target = next.pickup || { address: next.pickup_address };
    const app = getNavApp();
    if (app && next.pickup) openNavigation(app, target);
    else setChoosing(true);
  }
  return (
    <DriverLayout>
      <main className="rp drv-rp">
        <h1>Réservations</h1>
        {loading && <p className="rp-note" role="status">Chargement…</p>}
        {error && <p className="rp-bad" role="alert">{error}</p>}
        {canceled.length > 0 && (
          <section className="rp-box resa-canceled" role="status">
            {canceled.map((item) => (
              <div key={item.id} className="rp-row">
                <span className="rp-date"><b>{dateText(item.scheduled_at, { day: "numeric" })}</b><span>{dateText(item.scheduled_at, { month: "short" })}</span></span>
                <span className="rp-grow">
                  <b className="resa-title">{dateText(item.scheduled_at, { hour: "2-digit", minute: "2-digit" })} · {String(item.dropoff_address || "").split(",")[0]}</b>
                  <small className="rp-bad">Annulée par le client</small>
                </span>
              </div>
            ))}
            <button type="button" className="rp-btn" onClick={dismiss}>Compris</button>
          </section>
        )}
        {!loading && !error && !next && !canceled.length && (
          <div className="rp-hero" style={{ marginTop: 16 }}>
            <span className="rp-ring"><CalendarDays size={32} /></span>
            <h2>Aucune réservation</h2>
            <p>Vos courses acceptées à l’avance arrivent ici.</p>
          </div>
        )}
        {next && (
          <article className="rp-card resa-next">
            <div className="resa-map">
              {next.pickup && <MapView compact fit center={next.pickup} pickup={next.pickup} dropoff={next.dropoff || undefined} routeGeometry={next.routeGeometry || undefined} />}
              <span className="resa-in"><Clock size={16} />{untilText(next.scheduled_at)}</span>
            </div>
            <div className="resa-body">
              <div className="resa-line">
                <div className="rp-grow">
                  <small>{next === sorted[0] ? "Prochaine · " : ""}{dateText(next.scheduled_at, { weekday: "long", day: "numeric", month: "long" })}</small>
                  <b className="resa-hour">{dateText(next.scheduled_at, { hour: "2-digit", minute: "2-digit" })}</b>
                </div>
                {next.estimated_price != null && <b className="resa-price">{money(next.estimated_price)}</b>}
              </div>
              <div className="resa-line">
                <div className="resa-dots"><i /><u /><s /></div>
                <div className="rp-grow resa-places"><span>{next.pickup_address}</span><span>{next.dropoff_address}</span></div>
                {next.transport_number && <small>{next.transport_number}</small>}
              </div>
              {toConfirm && <p className="rp-warn resa-changed">Le client a changé l’heure ou l’adresse.</p>}
              <div className="resa-actions">
                {toConfirm
                  ? <button type="button" className="rp-btn white" onClick={() => acceptChange(next.id)}>Confirmer</button>
                  : <button type="button" className="rp-btn white" onClick={openRoute}><Navigation size={18} />Itinéraire</button>}
                <button type="button" className="rp-btn" onClick={() => cancel(next.id)}>{toConfirm ? "Refuser" : "Annuler"}</button>
              </div>
            </div>
          </article>
        )}
        {later.length > 0 && (
          <>
            <h2 className="rp-title">Ensuite<span>{later.length} course{later.length > 1 ? "s" : ""} · {money(later.reduce((sum, item) => sum + Number(item.estimated_price || 0), 0))}</span></h2>
            <div className="rp-box">
              {later.map((item) => (
                <button type="button" key={item.id} className="rp-row" onClick={() => { setPicked(item.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  <span className="rp-date"><b>{dateText(item.scheduled_at, { day: "numeric" })}</b><span>{dateText(item.scheduled_at, { month: "short" })}</span></span>
                  <span className="rp-grow">
                    <b className="resa-title">{dateText(item.scheduled_at, { hour: "2-digit", minute: "2-digit" })} · {String(item.dropoff_address || "").split(",")[0]}</b>
                    <small className={item.status === "modified_pending" ? "rp-warn" : "rp-ok"}>{item.status === "modified_pending" ? "À confirmer" : "Acceptée"}</small>
                  </span>
                  {item.estimated_price != null && <b>{money(item.estimated_price)}</b>}
                </button>
              ))}
            </div>
          </>
        )}
        <Modal open={choosing} onClose={() => setChoosing(false)} title="Ouvrir l’itinéraire dans" portal>
          <div className="rp-modal">
            {Object.entries(NAV_APPS).map(([id, label]) => (
              <button type="button" key={id} className="rp-btn" onClick={() => { setNavApp(id); openNavigation(id, next.pickup || { address: next.pickup_address }); setChoosing(false); }}><Navigation size={18} />{label}</button>
            ))}
          </div>
        </Modal>
      </main>
    </DriverLayout>
  );
}

const money = (value) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(value) || 0);
const dateText = (iso, options) => new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "Europe/Paris" }).format(new Date(iso));
function untilText(iso) {
  const minutes = Math.max(0, Math.round((new Date(iso) - Date.now()) / 60000));
  if (minutes < 60) return `Dans ${minutes} min`;
  if (minutes < 1440) return `Dans ${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, "0")}` : ""}`;
  const days = Math.floor(minutes / 1440);
  return `Dans ${days} jour${days > 1 ? "s" : ""}`;
}
export const Route = createFileRoute("/_authenticated/driver/reservations")({
  head: () => ({
    meta: [
      { title: "Réservations chauffeur · StrasDrive" },
      {
        name: "description",
        content: "Consultez et confirmez vos réservations à venir et leurs modifications sur StrasDrive.",
      },
      { property: "og:title", content: "Réservations chauffeur · StrasDrive" },
      {
        property: "og:description",
        content: "Consultez et confirmez vos réservations à venir et leurs modifications sur StrasDrive.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DriverReservations,
});
