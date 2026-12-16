import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Repeat2 } from "lucide-react";
import AdminLayout from "@/components/AdminLayout";
import { apiFetch } from "@/lib/archive-fetch";
import AdminPage, { num } from "@/components/admin/AdminPage";
import { Send, CheckCircle2, Flag, Undo2 } from "lucide-react";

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

const card = { padding: 20, color: "#edf4ff" };
const label = { display: "grid", gridTemplateColumns: "minmax(0,1fr) 130px", gap: 12, alignItems: "center", padding: "9px 0", fontSize: 14 };
const input = { width: "100%", fontSize: 16 };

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
    <AdminPage accent="#818cf8" narrow eyebrow="ACTIVITÉ" icon={Repeat2} title="Courses enchaînées."
      subtitle="Une nouvelle course proposée avant la fin de la course en cours. Désactivé par défaut, essais limités aux chauffeurs autorisés."
      actions={form && <span className={`badge ${form.enabled ? "badge-success" : "badge-neutral"}`} style={{ fontSize: 13, padding: "6px 14px" }}>{form.enabled ? "Activée" : "Désactivée"}</span>}
      kpis={[
        { label: "Proposées", value: num(stats.offered || 0), icon: Send, tone: "cyan", hint: "Offres envoyées aux chauffeurs" },
        { label: "Acceptées", value: num(stats.accepted || 0), icon: CheckCircle2, tone: "violet", hint: "Par les chauffeurs" },
        { label: "Réalisées", value: num(stats.completed || 0), icon: Flag, tone: "green", hint: "Courses terminées" },
        { label: "Annulées ou réattribuées", value: num(stats.released || 0), icon: Undo2, tone: "amber", hint: "Libérées après acceptation" },
      ]}>
      {error && <div role="alert" className="card" style={{ ...card, borderColor: "var(--destructive)" }}>{error}</div>}
      {message && <p role="status" style={{ color: "var(--drv-success, #86efac)" }}>{message}</p>}
      {!form && !error && <p>Chargement…</p>}
      {form && <>
        <section className="card" style={card}>
          <button type="button" role="switch" aria-checked={form.enabled} disabled={busy} className="btn btn-primary btn-full"
            onClick={() => save({ ...form, enabled: !form.enabled })}>
            {form.enabled ? "Désactiver immédiatement" : "Activer la fonctionnalité"}
          </button>
          <p style={{ color: form.enabled ? "#86efac" : "#94a8c1", fontWeight: 700, margin: "12px 0" }}>{form.enabled ? "ACTIVÉE" : "DÉSACTIVÉE"}</p>
          <label style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <input type="checkbox" checked={form.testOnly} onChange={(event) => setForm({ ...form, testOnly: event.target.checked })} />
            Limiter aux chauffeurs de test autorisés
          </label>
        </section>
        <section className="card" style={card}>
          <h2>Seuils et gestion des retards</h2>
          <label style={label}>Temps maximal avant dépose (secondes)<input className="input" style={input} type="number" min="30" max="600" value={form.maxRemainingSeconds} onChange={number("maxRemainingSeconds")} /></label>
          <label style={label}>Approche maximale après dépose (secondes)<input className="input" style={input} type="number" min="60" max="900" value={form.maxApproachSeconds} onChange={number("maxApproachSeconds")} /></label>
          <label style={label}>Fraîcheur maximale des itinéraires (secondes)<input className="input" style={input} type="number" min="15" max="45" value={form.routeMaxAgeSeconds} onChange={number("routeMaxAgeSeconds")} /></label>
          <label style={label}>Retard avant réattribution (secondes)<input className="input" style={input} type="number" min="300" max="3600" value={form.delayReleaseSeconds} onChange={number("delayReleaseSeconds")} /></label>
          <label style={label}>Temporisation anti-oscillation (secondes)<input className="input" style={input} type="number" min="30" max="900" value={form.delayGraceSeconds} onChange={number("delayGraceSeconds")} /></label>
          <p style={{ color: "var(--drv-muted, #a8b2c3)", fontSize: 12 }}>Les deux derniers seuils sont enregistrés, mais aucune pénalité ni réattribution automatique pour retard n’est appliquée avant validation métier.</p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save()}>Enregistrer les réglages</button>
        </section>
        <section className="card" style={card}>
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
        <section className="card" style={card}>
          <h2>Motifs techniques</h2>
          {!Object.keys(stats.failures || {}).length && <p style={{ color: "var(--drv-muted, #a8b2c3)" }}>Aucun motif enregistré.</p>}
          {Object.entries(stats.failures || {}).map(([reason, count]) => <div key={reason} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span>{reason}</span><strong>{count}</strong></div>)}
          <p style={{ color: "var(--drv-muted, #a8b2c3)", fontSize: 12 }}>Aucune adresse, conversation ou donnée de paiement n’est enregistrée dans ce journal.</p>
        </section>
      </>}
    </AdminPage>
  </AdminLayout>;
}
