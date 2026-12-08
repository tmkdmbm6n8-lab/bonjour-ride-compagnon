import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Repeat2 } from "lucide-react";
import AdminLayout from "@/components/AdminLayout";
import { apiFetch } from "@/lib/archive-fetch";

export const Route = createFileRoute("/_authenticated/admin/chained-rides")({
  head: () => ({
    meta: [
      { title: "Courses enchaînées · Administration StrasDrive" },
      { name: "description", content: "Activation contrôlée et supervision des réservations de courses enchaînées." },
      { property: "og:title", content: "Courses enchaînées · Administration StrasDrive" },
      { property: "og:description", content: "Activation contrôlée et supervision des réservations de courses enchaînées." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminChainedRides,
});

const card = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, padding: 16, marginBottom: 16, color: "var(--drv-text, #fafaf9)" };
const label = { display: "grid", gridTemplateColumns: "minmax(0,1fr) 130px", gap: 12, alignItems: "center", padding: "9px 0", fontSize: 14 };
const input = { background: "var(--background)", color: "var(--drv-text, #fafaf9)", border: "1px solid var(--border)", borderRadius: 10, padding: "9px 10px", width: "100%", fontSize: 16 };

function AdminChainedRides() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const response = await apiFetch("/api/admin/chained-rides");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Chargement impossible");
      setData(result);
      setForm(result.settings);
    } catch (err) { setError(err.message); }
  }
  useEffect(() => { load(); }, []);

  async function save(next = form) {
    if (busy || !next) return;
    if (next.enabled && !next.testOnly && !window.confirm("Activer les courses enchaînées pour tous les chauffeurs éligibles ?")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await apiFetch("/api/admin/chained-rides", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Enregistrement impossible");
      setMessage(next.enabled ? "Réglages enregistrés." : "Fonctionnalité désactivée ; les réservations existantes ont été remises en recherche.");
      await load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const number = (key) => (event) => setForm((current) => ({ ...current, [key]: Number(event.target.value) }));
  const stats = data?.stats || {};
  return <AdminLayout>
    <div style={{ maxWidth: 860, margin: "0 auto", padding: "16px 12px 60px" }}>
      <header style={{ marginBottom: 20 }}>
        <span style={{ color: "var(--gold-600)", fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>StrasDrive · Administration</span>
        <h1 style={{ display: "flex", alignItems: "center", gap: 10, margin: "5px 0", color: "var(--drv-text, #fafaf9)" }}><Repeat2 /> Courses enchaînées</h1>
        <p style={{ color: "var(--drv-muted, #a8b2c3)", margin: 0 }}>Désactivé par défaut. Les premiers essais restent limités aux chauffeurs expressément autorisés.</p>
      </header>
      {error && <div role="alert" style={{ ...card, borderColor: "var(--destructive)" }}>{error}</div>}
      {message && <p role="status" style={{ color: "var(--drv-success, #86efac)" }}>{message}</p>}
      {!form && !error && <p>Chargement…</p>}
      {form && <>
        <section style={card}>
          <button type="button" role="switch" aria-checked={form.enabled} disabled={busy} className="btn btn-primary btn-full"
            onClick={() => save({ ...form, enabled: !form.enabled })}>
            {form.enabled ? "Désactiver immédiatement" : "Activer la fonctionnalité"}
          </button>
          <p style={{ color: form.enabled ? "var(--drv-success, #86efac)" : "var(--drv-muted, #a8b2c3)", fontWeight: 700 }}>{form.enabled ? "ACTIVÉE" : "DÉSACTIVÉE"}</p>
          <label style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <input type="checkbox" checked={form.testOnly} onChange={(event) => setForm({ ...form, testOnly: event.target.checked })} />
            Limiter aux chauffeurs de test autorisés
          </label>
        </section>
        <section style={card}>
          <h2>Seuils et gestion des retards</h2>
          <label style={label}>Temps maximal avant dépose (secondes)<input style={input} type="number" min="30" max="600" value={form.maxRemainingSeconds} onChange={number("maxRemainingSeconds")} /></label>
          <label style={label}>Approche maximale après dépose (secondes)<input style={input} type="number" min="60" max="900" value={form.maxApproachSeconds} onChange={number("maxApproachSeconds")} /></label>
          <label style={label}>Fraîcheur maximale des itinéraires (secondes)<input style={input} type="number" min="15" max="45" value={form.routeMaxAgeSeconds} onChange={number("routeMaxAgeSeconds")} /></label>
          <label style={label}>Retard avant réattribution (secondes)<input style={input} type="number" min="300" max="3600" value={form.delayReleaseSeconds} onChange={number("delayReleaseSeconds")} /></label>
          <label style={label}>Temporisation anti-oscillation (secondes)<input style={input} type="number" min="30" max="900" value={form.delayGraceSeconds} onChange={number("delayGraceSeconds")} /></label>
          <p style={{ color: "var(--drv-muted, #a8b2c3)", fontSize: 12 }}>Les deux derniers seuils sont enregistrés, mais aucune pénalité ni réattribution automatique pour retard n’est appliquée avant validation métier.</p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save()}>Enregistrer les réglages</button>
        </section>
        <section style={card}>
          <h2>Chauffeurs de test autorisés</h2>
          {!data.drivers.length && <p>Aucun chauffeur enregistré.</p>}
          <div style={{ display: "grid", gap: 8, maxHeight: 320, overflow: "auto" }}>
            {data.drivers.map((driver) => <label key={driver.id} style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <input type="checkbox" checked={form.allowedDriverIds.includes(driver.id)} onChange={(event) => setForm({
                ...form,
                allowedDriverIds: event.target.checked
                  ? [...form.allowedDriverIds, driver.id]
                  : form.allowedDriverIds.filter((id) => id !== driver.id),
              })} />
              <span>{driver.name} · {driver.approved ? "approuvé" : "non approuvé"} · {driver.online ? "en ligne" : "hors ligne"}</span>
            </label>)}
          </div>
          <button type="button" className="btn btn-primary mt-3" disabled={busy} onClick={() => save()}>Enregistrer les autorisations</button>
        </section>
        <section style={{ ...card, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 12 }}>
          {[["Proposées", stats.offered], ["Acceptées", stats.accepted], ["Réalisées", stats.completed], ["Annulées / réattribuées", stats.released]].map(([name, value]) =>
            <div key={name}><span style={{ color: "var(--drv-muted, #a8b2c3)", fontSize: 12 }}>{name}</span><strong style={{ display: "block", fontSize: 24 }}>{value || 0}</strong></div>)}
        </section>
        <section style={card}>
          <h2>Motifs techniques</h2>
          {!Object.keys(stats.failures || {}).length && <p style={{ color: "var(--drv-muted, #a8b2c3)" }}>Aucun motif enregistré.</p>}
          {Object.entries(stats.failures || {}).map(([reason, count]) => <div key={reason} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span>{reason}</span><strong>{count}</strong></div>)}
          <p style={{ color: "var(--drv-muted, #a8b2c3)", fontSize: 12 }}>Aucune adresse, conversation ou donnée de paiement n’est enregistrée dans ce journal.</p>
        </section>
      </>}
    </div>
  </AdminLayout>;
}
