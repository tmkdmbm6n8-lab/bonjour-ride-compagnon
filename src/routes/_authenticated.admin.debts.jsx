import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import AdminLayout from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/archive-fetch";
import { money } from "@/components/ui/bits";

export const Route = createFileRoute("/_authenticated/admin/debts")({
  head: () => ({
    meta: [
      { title: "Impayés · Administration StrasDrive" },
      { name: "description", content: "Soldes impayés des passagers, avances StrasDrive et restrictions d’appareils." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DebtsPage,
});

const statusLabels = { open: "Exigible", settled: "Régularisée", disputed: "Contestée", written_off: "Abandonnée" };
const actions = { set_fee: "Fixer les frais réels", dispute: "Ouvrir une contestation", reopen: "Rouvrir", write_off: "Abandonner la créance", device_lift: "Lever la restriction d’appareil" };
const euros = (c) => money((c || 0) / 100);

function DebtsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ status: "", q: "", from: "", to: "" });
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (opts) => {
    const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    const r = await apiFetch(`/api/admin/debts?${params}`, opts);
    const d = await r.json();
    if (d.error) setError(d.error); else { setError(""); setData(d); }
  }, [filters]);
  useEffect(() => { load(); }, [load]);
  const act = async (debt, action) => {
    const reason = window.prompt(`${actions[action]} — motif obligatoire (journalisé)`);
    if (!reason) return;
    let amountCents = null;
    if (action === "set_fee") {
      const v = window.prompt("Frais réels justifiés, en centimes");
      if (v == null) return;
      amountCents = Number(v);
    }
    setBusy(true);
    await load({ method: "POST", body: JSON.stringify({ debtId: debt.id, action, reason, amountCents }) }).finally(() => setBusy(false));
  };
  const t = data?.totals;
  return (
    <AdminLayout>
      <div className="mx-auto max-w-5xl p-4">
        <h1 className="mb-2 text-2xl font-bold">Impayés</h1>
        <p className="mb-4 text-sm text-muted-foreground">Toute intervention exige un motif et reste inscrite dans l’historique de la dette.</p>
        {error && <p role="alert" className="mb-4 text-destructive">{error}</p>}
        {!data && !error && <p role="status">Chargement…</p>}
        {t && (
          <dl className="mb-6 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[["Passagers endettés", t.riders], ["Créances restantes", euros(t.dueCents)], ["Avancé par StrasDrive", euros(t.advancedCents)],
              ["Frais de régularisation", euros(t.feeCents)], ["Montants récupérés", euros(t.repaidCents)], ["Contestations", t.disputed],
              ["Appareils restreints", t.activeDevices], ["Appareils contestés", t.disputedDevices]].map(([k, v]) => (
              <div key={k} className="card p-3"><dt className="text-muted-foreground">{k}</dt><dd className="mono-nums text-lg font-semibold">{v}</dd></div>
            ))}
          </dl>
        )}
        <div className="mb-4 grid gap-2 sm:grid-cols-4">
          <input className="input" placeholder="Passager ou course (identifiant)" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
          <select className="input" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} aria-label="Statut">
            <option value="">Tous les statuts</option>
            {Object.entries(statusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input className="input" type="date" aria-label="Du" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
          <input className="input" type="date" aria-label="Au" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        </div>
        {data?.debts.length === 0 && <p>Aucun impayé.</p>}
        {data?.debts.map((d) => (
          <article key={d.id} className="card mb-3 p-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>{statusLabels[d.status]} · reste {euros(d.due_cents)}</strong>
              <span className="text-muted-foreground">{new Date(d.created_at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}</span>
            </div>
            <p className="mt-1 break-all text-muted-foreground">Passager {d.rider_id} · course {d.ride_id}</p>
            <p className="mt-1">Prix définitif {euros(d.final_cents)} · encaissé {euros(d.captured_cents)} · avancé {euros(d.advanced_cents)} · frais {d.regularization_fee_cents == null ? "non déterminés" : euros(d.regularization_fee_cents)} · remboursé {euros(d.repaid_cents)}</p>
            <ul className="mt-2 text-xs text-muted-foreground">
              {d.events.map((e) => <li key={e.id}>{new Date(e.created_at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })} — {e.kind} {e.amount_cents ? euros(e.amount_cents) : ""} {e.reason}</li>)}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2">
              {Object.keys(actions).map((a) => <Button key={a} size="sm" variant="outline" disabled={busy} onClick={() => act(d, a)}>{actions[a]}</Button>)}
            </div>
          </article>
        ))}
      </div>
    </AdminLayout>
  );
}
