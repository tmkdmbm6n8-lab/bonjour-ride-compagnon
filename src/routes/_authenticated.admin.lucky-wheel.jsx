import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import AdminLayout from "@/components/AdminLayout";
import { apiFetch } from "@/lib/archive-fetch";
import { money } from "@/components/ui/bits";

export const Route = createFileRoute("/_authenticated/admin/lucky-wheel")({
  head: () => ({ meta: [{ title: "Roue de la chance · Administration StrasDrive" }, { name: "robots", content: "noindex" }] }),
  component: AdminLuckyWheel,
});

const card = { background: "#14161d", border: "1px solid rgba(255,255,255,.08)", borderRadius: 16, padding: 16, marginBottom: 16 };
const label = { display: "grid", gridTemplateColumns: "minmax(0,1fr) 120px", gap: 10, alignItems: "center", padding: "8px 0", color: "#e7e5e4", fontSize: 14 };
const input = { background: "#0c0a09", color: "#fafaf9", border: "1px solid rgba(255,255,255,.16)", borderRadius: 10, padding: "8px 10px", width: "100%", fontSize: 16 };
const dt = (v) => (v ? new Date(v).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : "—");
const STATUS = { completed: "Terminée", cancelled: "Annulée", no_drivers: "Sans chauffeur", searching: "Recherche", queued: "Course suivante réservée", accepted: "Acceptée", arrived: "Chauffeur arrivé", in_progress: "En cours" };

function AdminLuckyWheel() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [driverEmail, setDriverEmail] = useState("");

  async function load(method = "GET", body) {
    setBusy(true); setError(""); setSaved("");
    try {
      const res = await apiFetch("/api/admin/lucky-wheel", method === "PUT"
        ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Erreur de chargement");
      setData(d); setForm(d.settings);
      if (method === "PUT") {
        if (body?.action === "force_win" && d.settings?.testForceWin !== body.value) throw new Error("Le serveur n’a pas confirmé le mode test. Vérifiez la migration SQL et le déploiement.");
        setSaved(body?.action === "force_win" ? (body.value ? "Gain garanti activé à 100 %." : "Gain garanti désactivé.") : "Réglages enregistrés.");
      }
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  useEffect(() => { load(); }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "number" ? Number(e.target.value) : e.target.value }));
  const s = data?.stats;

  return (
    <AdminLayout>
      <div style={{ maxWidth: 840, margin: "0 auto", padding: "16px 12px 60px", color: "#fafaf9" }}>
        <header style={{ marginBottom: 20 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: "#d8b668", textTransform: "uppercase", letterSpacing: ".06em" }}>StrasDrive · Administration</span>
          <h1 style={{ fontSize: "clamp(22px,5vw,28px)", margin: "4px 0" }}>Roue de la chance</h1>
          <p style={{ color: "#a8a29e", fontSize: 14, margin: 0 }}>À activer seulement après validation juridique, financière et technique.</p>
        </header>
        {error && <div style={{ ...card, borderColor: "#dc2626", color: "#fca5a5" }}>{error}</div>}
        {!form && !error && <p style={{ color: "#a8a29e" }}>Chargement…</p>}
        {form && (
          <>
            <section style={card}>
              <button type="button" role="switch" aria-checked={form.enabled} disabled={busy}
                onClick={() => load("PUT", { ...form, enabled: !form.enabled })}
                style={{ ...label, gridTemplateColumns: "minmax(0,1fr) auto", width: "100%", background: "none", border: 0, cursor: "pointer", textAlign: "left" }}>
                <span><strong>Activation globale</strong><br /><span style={{ color: form.enabled ? "#eab308" : "#a8a29e", fontSize: 12, fontWeight: 700 }}>{form.enabled ? "ACTIVE" : "DÉSACTIVÉE"}</span></span>
                <span className={`drv-switch ${form.enabled ? "on" : ""}`}><span className="knob" /></span>
              </button>
            </section>
            <section style={card}>
              <h2 style={{ fontSize: 16 }}>Chauffeurs autorisés — courses offertes</h2>
              <p style={{ color: "#a8a29e", fontSize: 13 }}>Configuration préparatoire. Attribution contrôlée inactive jusqu’à validation du verrouillage serveur. Plafond prévu : 30 €.</p>
              {(form.controlledDriverEmails || []).map(email => <div key={email} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 0", alignItems: "center" }}><span style={{ overflowWrap: "anywhere" }}>{email}</span><button type="button" disabled={busy} className="btn" onClick={() => load("PUT", { action: "controlled_config", emails: form.controlledDriverEmails.filter(e => e !== email) })}>Supprimer</button></div>)}
              <input type="email" aria-label="Adresse du chauffeur" placeholder="Adresse e-mail du chauffeur" style={input} value={driverEmail} onChange={e => setDriverEmail(e.target.value)} />
              <button type="button" className="btn btn-primary btn-full mt-2" disabled={busy || !driverEmail.trim()} onClick={() => load("PUT", { action: "controlled_config", emails: [...(form.controlledDriverEmails || []), driverEmail.trim()] })}>Ajouter le chauffeur</button>
            </section>
            <section style={{ ...card, borderColor: form.testForceWin ? "#dc2626" : "rgba(255,255,255,.08)" }}>
              <h2 style={{ fontSize: 16, margin: "0 0 8px" }}>Mode test</h2>
              <p style={{ fontSize: 13, color: "#fca5a5" }}>Réservé aux tests : les gains peuvent financer de vraies courses. Les plafonds et budgets restent applicables.</p>
              <p role="status" style={{ fontWeight: 700, color: form.testForceWin ? "#86efac" : "#a8a29e" }}>Gain garanti : {form.testForceWin ? "ACTIF · 100 %" : "DÉSACTIVÉ"}</p>
              {!form.enabled && <p style={{ color: "#fca5a5", fontSize: 13 }}>Activez d’abord la roue globalement.</p>}
              <button type="button" className="btn btn-primary btn-full mt-2" disabled={busy || !form.enabled} aria-pressed={!!form.testForceWin}
                style={form.testForceWin ? { background: "#b91c1c", color: "#fff", borderColor: "#b91c1c" } : undefined}
                onClick={() => { if (form.testForceWin || window.confirm("Activer les gains garantis pour tous les clients éligibles ?")) load("PUT", { action: "force_win", value: !form.testForceWin }); }}>
                {busy ? "Veuillez patienter…" : form.testForceWin ? "Désactiver le gain garanti" : "Activer le gain garanti à 100 %"}
              </button>
              <button type="button" className="btn btn-full mt-2" disabled={busy} style={{ color: "#fca5a5", border: "1px solid #dc2626" }}
                onClick={() => { if (window.confirm("Réinitialiser les participations de tous les clients ? Les gains non réservés seront invalidés. L’historique et les courses réservées seront conservés.")) load("PUT", { action: "reset_participations" }); }}>
                Réinitialiser toutes les participations
              </button>
              {form.testResetAt && <p style={{ fontSize: 12, color: "#a8a29e" }}>Dernière réinitialisation : {dt(form.testResetAt)}</p>}
            </section>
            <section style={card}>
              <h2 style={{ fontSize: 16, margin: "0 0 6px" }}>Réglages</h2>
              <label style={label}>Budget quotidien (€, coût chauffeur)<input style={input} type="number" min="0" step="1" value={form.dailyBudget} onChange={set("dailyBudget")} /></label>
              <label style={label}>Budget mensuel (€, coût chauffeur)<input style={input} type="number" min="0" step="1" value={form.monthlyBudget} onChange={set("monthlyBudget")} /></label>
              <label style={label}>Prix maximal d’une course éligible (€)<input style={input} type="number" min="0" step="1" value={form.maxFare} onChange={set("maxFare")} /></label>
              <label style={label}>Blocage après tirage non suivi d’une course (heures)<input style={input} type="number" min="0" step="1" value={form.blockHours} onChange={set("blockHours")} /></label>
              <label style={label}>Courses terminées et payées avant de jouer<input style={input} type="number" min="0" step="1" value={form.minCompletedRides} onChange={set("minCompletedRides")} /></label>
              <label style={label}>Après une course gagnée et terminée
                <select style={input} value={form.afterWinMode} onChange={set("afterWinMode")}>
                  <option value="immediate">Rejouer tout de suite</option>
                  <option value="cooldown">Attendre un délai</option>
                  <option value="never">Plus jamais</option>
                </select>
              </label>
              {form.afterWinMode === "cooldown" && (
                <label style={label}>Délai après un gain (heures)<input style={input} type="number" min="0" step="1" value={form.afterWinHours} onChange={set("afterWinHours")} /></label>
              )}
              <button type="button" className="btn btn-primary btn-full mt-2" disabled={busy} onClick={() => load("PUT", form)}>Enregistrer</button>
              {saved && <p style={{ color: "#86efac", fontSize: 13, marginTop: 8 }}>{saved}</p>}
              <p style={{ color: "#a8a29e", fontSize: 12, marginTop: 8 }}>Budget atteint : les nouvelles participations sont suspendues, les chances ne changent jamais et les gains déjà accordés restent honorés.</p>
            </section>
            <section style={{ ...card, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12 }}>
              {[["Participations", s.total], ["Gagnants", s.winners], ["Perdants", s.losers], ["Taux de réussite", `${(s.winRate * 100).toFixed(1).replace(".", ",")} %`],
                ["Courses offertes (prix client)", money(s.offeredTotal)], ["Coût réel StrasDrive", money(s.realCost)], ["Gains en attente", s.pendingWins]].map(([k, v]) => (
                <div key={k}><div style={{ color: "#a8a29e", fontSize: 12 }}>{k}</div><div style={{ fontSize: 20, fontWeight: 700 }}>{v}</div></div>
              ))}
            </section>
            <section style={card}>
              <h2 style={{ fontSize: 16, margin: "0 0 8px" }}>Historique des participations</h2>
              {!data.history.length && <p style={{ color: "#a8a29e", fontSize: 14 }}>Aucune participation.</p>}
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                  {data.history.length > 0 && <thead><tr style={{ color: "#a8a29e", textAlign: "left" }}>{["Date", "Client", "Prix", "Cases", "Résultat", "Course", "Coût", "Prochaine dispo."].map((h) => <th key={h} style={{ padding: 6 }}>{h}</th>)}</tr></thead>}
                  <tbody>
                    {data.history.map((h) => (
                      <tr key={h.id} style={{ borderTop: "1px solid rgba(255,255,255,.06)" }}>
                        <td style={{ padding: 6 }}>{dt(h.created_at)}</td>
                        <td style={{ padding: 6, fontFamily: "monospace" }}>{h.user_id.slice(0, 8)}</td>
                        <td style={{ padding: 6 }}>{money(h.fare_total)}</td>
                        <td style={{ padding: 6 }}>{h.segments}</td>
                        <td style={{ padding: 6, color: h.won ? "#eab308" : "#a8a29e", fontWeight: 700 }}>{h.won ? "Gagné" : "Perdu"}</td>
                        <td style={{ padding: 6 }}>{h.ride_id ? STATUS[h.rideStatus] || "—" : "Non réservée"}</td>
                        <td style={{ padding: 6 }}>{h.won && h.rideStatus === "completed" ? money(h.driver_cost) : "—"}</td>
                        <td style={{ padding: 6 }}>{dt(h.next_available_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </AdminLayout>
  );
}
