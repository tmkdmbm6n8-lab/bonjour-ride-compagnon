import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plane, TrainFront, MapPin, Flag, CalendarDays, Clock, AlertCircle, Info, CheckCircle2 } from "lucide-react";
import DriverLayout from "@/components/DriverLayout";
import { apiFetch } from "@/lib/archive-fetch";
import { scheduleReminders } from "@/lib/native-device";

function DriverReservations() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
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
  const pending = items.filter((item) => item.status === "modified_pending").length;
  const next = sorted[0];
  const [filter, setFilter] = useState("all");
  const visible = filter === "changes" ? sorted.filter((item) => item.status === "modified_pending") : sorted;
  return (
    <DriverLayout>
      <main className="driver-tab-page drv-cockpit-page drv-res-theme">
        <header className="driver-account-heading">
          <div>
            <h1>Réservations</h1>
            <p className="small muted" style={{ marginTop: 6 }}>
              Organisez vos prochaines courses à l’avance.
            </p>
          </div>
        </header>
        <section
          className="card card-pad"
          style={{
            background: "linear-gradient(145deg,#1a1a1d,#141416)",
            border: "1px solid #ffffff40",
            padding: 18,
            marginBottom: 18,
          }}
          aria-label="Résumé des réservations"
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#ffffff" }}>
            <CalendarDays size={20} />
            <strong>Votre planning</strong>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 16 }}>
            {[
              ["À venir", items.length, CalendarDays],
              ["À confirmer", pending, AlertCircle],
            ].map(([label, count, Icon]) => (
              <div
                key={label}
                style={{ padding: 12, borderRadius: 14, background: "#ffffff06", border: "1px solid #ffffff12" }}
              >
                <Icon size={18} color="#ffffff" />
                <div style={{ fontSize: 28, fontWeight: 750, margin: "6px 0" }}>{loading || error ? "—" : count}</div>
                <span className="small muted">{label}</span>
              </div>
            ))}
          </div>
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "center",
              marginTop: 16,
              paddingTop: 14,
              borderTop: "1px solid #ffffff12",
            }}
          >
            <Clock size={19} color="#ffffff" style={{ flexShrink: 0 }} />
            <div>
              <div className="small muted">Prochaine prise en charge</div>
              <strong style={{ fontSize: 14 }}>
                {loading || error
                  ? "—"
                  : next
                    ? new Date(next.scheduled_at).toLocaleString("fr-FR", {
                        weekday: "long",
                        day: "numeric",
                        month: "long",
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Europe/Paris",
                      })
                    : "Aucune course programmée"}
              </strong>
            </div>
          </div>
        </section>
        <section aria-labelledby="driver-reservations-title">
          <div style={{ display: "flex", gap: 8, margin: "12px 0" }}>
            {[
              ["all", "Toutes"],
              ["changes", "À confirmer"],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                style={{
                  flex: 1,
                  padding: "10px 8px",
                  borderRadius: 12,
                  border: "1px solid " + (filter === value ? "#ffffff" : "#ffffff20"),
                  background: filter === value ? "#ffffff18" : "#141416",
                  color: filter === value ? "#ffffff" : "#e4e6ea",
                  fontWeight: 600,
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <h2 id="driver-reservations-title" style={{ fontSize: 17 }}>
            Vos prochaines courses
          </h2>
          {loading && (
            <p className="small muted mt-3" role="status">
              Chargement des réservations…
            </p>
          )}
          {error && (
            <p role="alert" style={{ color: "#ff5c5c" }}>
              {error}
            </p>
          )}
          {!loading && !error && !visible.length && (
            <div className="card card-pad" style={{ textAlign: "center", padding: "26px 18px", marginTop: 12 }}>
              <div
                style={{
                  display: "grid",
                  placeItems: "center",
                  width: 56,
                  height: 56,
                  borderRadius: 18,
                  background: "#ffffff12",
                  color: "#ffffff",
                  margin: "0 auto 14px",
                }}
              >
                <CalendarDays size={28} />
              </div>
              <strong>{filter === "changes" ? "Aucune modification à confirmer" : "Aucune réservation à venir"}</strong>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.5 }}>
                {filter === "changes"
                  ? "Les changements demandés par vos clients apparaîtront ici."
                  : "Vos réservations acceptées apparaîtront ici, dans l’ordre des prises en charge."}
              </p>
            </div>
          )}
          <div className="flex-col gap-3 mt-4">
            {visible.map((item) => (
              <article key={item.id} className="card card-pad">
                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#ffffff", fontWeight: 700 }}>
                  {item.transport_type === "flight" ? <Plane size={19} /> : <TrainFront size={19} />} Réservation{" "}
                  <span style={{ marginLeft: "auto", fontSize: 12, color: "#a4a9b4" }}>{item.transport_number}</span>
                </div>
                <p style={{ fontWeight: 700, margin: "12px 0" }}>
                  {new Date(item.scheduled_at).toLocaleString("fr-FR", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Europe/Paris",
                  })}
                </p>
                <p style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <MapPin size={17} color="#3fbf87" />
                  {item.pickup_address}
                </p>
                <p style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8 }}>
                  <Flag size={17} color="#ff5c5c" />
                  {item.dropoff_address}
                </p>
                {item.status === "modified_pending" ? (
                  <div
                    style={{
                      background: "rgba(255, 255, 255, 0.12)",
                      border: "1px solid #ffffff",
                      borderRadius: 12,
                      padding: 12,
                      margin: "12px 0",
                    }}
                  >
                    <p style={{ color: "#ffffff", fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                      ⚠️ Le client a modifié les horaires ou adresses
                    </p>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <button type="button" className="btn btn-primary" onClick={() => acceptChange(item.id)}>
                        Confirmer
                      </button>
                      <button type="button" className="btn btn-secondary" onClick={() => cancel(item.id)}>
                        Refuser
                      </button>
                    </div>
                  </div>
                ) : (
                  <p style={{ fontSize: 12, color: "#3fbf87", margin: "12px 0" }}>
                    Acceptée
                    {item.estimated_price != null
                      ? " · " + Number(item.estimated_price).toFixed(2).replace(".", ",") + " €"
                      : ""}
                  </p>
                )}
                {item.status !== "modified_pending" && (
                  <button type="button" className="btn btn-secondary" onClick={() => cancel(item.id)}>
                    Annuler la réservation
                  </button>
                )}
              </article>
            ))}
          </div>
        </section>
        <section className="card card-pad" style={{ padding: 16, marginTop: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 14 }}>
            <Info size={19} color="#ffffff" />
            <strong>Bien préparer vos réservations</strong>
          </div>
          {[
            [
              Clock,
              "Anticipez votre départ",
              "Prévoyez suffisamment de temps pour rejoindre le lieu de prise en charge.",
            ],
            [
              MapPin,
              "Vérifiez votre trajet",
              "Consultez les adresses et les références de train ou de vol disponibles.",
            ],
            [
              CheckCircle2,
              "Restez attentif aux changements",
              "Confirmez les modifications du client depuis cette page.",
            ],
          ].map(([Icon, title, description]) => (
            <div key={title} style={{ display: "flex", gap: 12, alignItems: "flex-start", marginTop: 14 }}>
              <Icon size={18} color="#ffffff" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong style={{ fontSize: 13 }}>{title}</strong>
                <p className="small muted" style={{ marginTop: 4, lineHeight: 1.5 }}>
                  {description}
                </p>
              </div>
            </div>
          ))}
        </section>
      </main>
    </DriverLayout>
  );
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
