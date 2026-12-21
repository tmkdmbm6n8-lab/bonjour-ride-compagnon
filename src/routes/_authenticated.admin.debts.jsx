import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import AdminLayout from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/archive-fetch";
import { money } from "@/components/ui/bits";
import { Wallet, Users, HandCoins, Undo2, Smartphone, AlertTriangle } from "lucide-react";
import AdminPage, { num } from "@/components/admin/AdminPage";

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
      <AdminPage accent="#fb7185" eyebrow="ARGENT" icon={Wallet} title="Les impayés." subtitle="Toute intervention exige un motif et reste inscrite dans l’historique de la dette."
        kpis={[
          { label: "Créances restantes", value: t ? euros(t.dueCents) : "—", icon: Wallet, tone: "red", hint: t ? `${num(t.riders)} passager${t.riders > 1 ? "s" : ""} endetté${t.riders > 1 ? "s" : ""}` : undefined, onClick: () => setFilters({ ...filters, status: "open" }) },
          { label: "Avancé par StrasDrive", value: t ? euros(t.advancedCents) : "—", icon: HandCoins, tone: "amber", hint: t ? `Frais de régularisation : ${euros(t.feeCents)}` : undefined },
          { label: "Montants récupérés", value: t ? euros(t.repaidCents) : "—", icon: Undo2, tone: "green", hint: "Remboursés par les passagers" },
          { label: "Contestations", value: num(t?.disputed), icon: AlertTriangle, tone: "violet", hint: t ? `${num(t.activeDevices)} appareil(s) restreint(s) · ${num(t.disputedDevices)} contesté(s)` : undefined, onClick: () => setFilters({ ...filters, status: "disputed" }) },
        ]}>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {!data && !error && <p role="status">Chargement…</p>}
        <div className="adm-toolbar" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))" }}>
          <input className="input" placeholder="Passager ou course (identifiant)" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
          <select className="input" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} aria-label="Statut">
            <option value="">Tous les statuts</option>
            {Object.entries(statusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input className="input" type="date" aria-label="Du" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
          <input className="input" type="date" aria-label="Au" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        </div>
        {data?.debts.length === 0 && <div className="card card-pad"><p className="muted">Aucun impayé pour ces filtres.</p></div>}
        {data?.debts.map((d) => (
          <article key={d.id} className="card card-pad text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>{statusLabels[d.status]} · {({ no_show: "passager absent (espèces)", cancellation: "annulation (espèces)" }[d.kind]) || "supplément d’attente"} · reste {euros(d.due_cents)}</strong>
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
      </AdminPage>
    </AdminLayout>
  );
}
