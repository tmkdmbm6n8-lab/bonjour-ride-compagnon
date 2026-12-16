import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ShieldAlert, ChevronLeft, ChevronRight, RefreshCw, ToggleRight, UserSearch, Gavel } from "lucide-react";
import AdminPage, { num } from "@/components/admin/AdminPage";
import AdminLayout from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/archive-fetch";
import { money } from "@/components/ui/bits";

export const Route = createFileRoute("/_authenticated/admin/fraud")({
  head: () => ({
    meta: [
      { title: "Suspicion de fraude · Administration StrasDrive" },
      {
        name: "description",
        content: "Examen humain des annulations et dossiers de suspicion de fraude StrasDrive.",
      },
      { property: "og:title", content: "Suspicion de fraude · Administration StrasDrive" },
      {
        property: "og:description",
        content: "Surveillance, avertissements et décisions administratives motivées.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FraudPage,
});
const statuses = {
  silent: "Surveillance silencieuse",
  warned: "Avertissement envoyé",
  review: "À examiner",
  reviewing: "En cours d’examen",
  dismissed: "Classé sans suite",
  temporary_suspension: "Suspension temporaire",
  permanent_suspension: "Suspension définitive",
};
const switches = {
  finance_enabled: "Nouvelles opérations financières",
  approach_enabled: "Anomalies d’approche",
  compensation_enabled: "Compensation passager",
  commission_monitor_enabled: "Commissions potentielles",
  cash_monitor_enabled: "Annulations en espèces",
  debt_enabled: "Impayés et avance StrasDrive",
};
function FraudPage() {
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [page, setPage] = useState(1),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState(null),
    [reason, setReason] = useState(""),
    [action, setAction] = useState("note");
  const load = useCallback(async () => {
    setError("");
    try {
      const res = await apiFetch(`/api/admin/fraud?page=${page}&status=${status}`);
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Chargement impossible");
      setData(result);
    } catch (error) {
      setError(error.message);
    }
  }, [page, status]);
  useEffect(() => {
    load();
  }, [load]);
  async function mutate(method, body) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch("/api/admin/fraud", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Enregistrement impossible");
      setReason("");
      await load();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <AdminLayout>
      <AdminPage accent="#f97316" eyebrow="SÉCURITÉ" icon={ShieldAlert} title="Suspicion de fraude."
        subtitle="Ces indicateurs signalent une suspicion, pas une fraude prouvée. Toute suspension nécessite une décision humaine motivée."
        actions={<Button variant="outline" size="icon" aria-label="Actualiser les dossiers" onClick={load}><RefreshCw /></Button>}
        kpis={[
          { label: "Dossiers affichés", value: num(data?.cases?.length), icon: UserSearch, tone: "red", hint: "Chauffeurs à examiner sur cette page" },
          { label: "Dispositifs actifs", value: data ? `${Object.keys(switches).filter((k) => data.settings[k]).length} / ${Object.keys(switches).length}` : "—", icon: ToggleRight, tone: "cyan", hint: "Contrôles automatiques allumés" },
          { label: "Décisions prises", value: num(data?.cases?.reduce((n, r) => n + (r.decisions?.length || 0), 0)), icon: Gavel, tone: "violet", hint: "Sur les dossiers affichés" },
        ]}>
        {error && (
          <p role="alert" className="mb-4 text-destructive">
            {error}
          </p>
        )}
        {!data && !error && <p role="status">Chargement…</p>}
        {data && (
          <>
            <section className="card card-pad">
              <h2 className="mb-3 font-semibold">Activation des dispositifs</h2>
              {Object.entries(switches).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-4 py-2 text-sm">
                  <span>
                    {label}
                    {key === "finance_enabled" &&
                      !data.settings.live_authorized &&
                      " · Autorisation en attente"}
                  </span>
                  <input
                    type="checkbox"
                    checked={data.settings[key]}
                    disabled={busy || (key === "finance_enabled" && !data.settings.live_authorized)}
                    onChange={(e) => mutate("PUT", { key, value: e.target.checked })}
                  />
                </label>
              ))}
            </section>
            <label className="mb-4 block text-sm">
              Statut
              <select
                className="input ml-2 max-w-full"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tous les dossiers</option>
                {Object.entries(statuses).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {!data.cases.length && (
              <p className="py-8 text-muted-foreground">Aucun dossier pour cette sélection.</p>
            )}
            {data.cases.map((row) => (
              <article
                key={row.driver_id}
                className="card card-pad"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">{row.profile?.name || "Chauffeur"}</h2>
                    <p className="break-all text-xs text-muted-foreground">{row.driver_id}</p>
                    <p className="text-xs text-muted-foreground">
                      Inscription :{" "}
                      {row.profile?.created_at
                        ? new Date(row.profile.created_at).toLocaleDateString("fr-FR")
                        : "—"}
                    </p>
                  </div>
                  <span className="text-sm">{statuses[row.status]}</span>
                </div>
                <dl className="my-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {[
                    ["Courses", row.totalRides],
                    ["Taux espèces", `${row.cashRate.toFixed(2)} %`],
                    ["Avant avertissement", money(row.commission_before_cents / 100)],
                    ["Après avertissement", money(row.commission_after_cents / 100)],
                    ["Total potentiel", money(row.commission_total_cents / 100)],
                    ["Carte", row.summary?.card || 0],
                    ["Espèces", row.summary?.cash || 0],
                    ["Après arrivée", row.summary?.afterArrival || 0],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="font-semibold">{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mb-3 text-xs text-muted-foreground">
                  Journées sous surveillance : {row.cash_watch_days.join(", ") || "Aucune"} ·
                  Transmission :{" "}
                  {row.referred_at ? new Date(row.referred_at).toLocaleString("fr-FR") : "—"}
                </p>
                <Button
                  variant="outline"
                  onClick={() => {
                    setSelected(selected === row.driver_id ? null : row.driver_id);
                    setReason("");
                  }}
                >
                  Examiner le dossier
                </Button>
                {selected === row.driver_id && (
                  <div className="mt-4 border-t border-border pt-4">
                    <div className="mb-4 overflow-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr>
                            <th>Course</th>
                            <th>Motif / auteur</th>
                            <th>Potentiel</th>
                            <th>Perçu</th>
                          </tr>
                        </thead>
                        <tbody>
                          {row.facts
                            .filter((f) => f.cancelled_at)
                            .map((f) => (
                              <tr
                                key={`${f.ride_id}:${f.accepted_at}`}
                                className="border-b border-border"
                              >
                                <td className="py-2">{f.ride_id}</td>
                                <td>
                                  {f.cancellation_reason || "—"} ·{" "}
                                  {f.cancellation_actor || "inconnu"}
                                </td>
                                <td>{money(f.potential_commission_cents / 100)}</td>
                                <td>{money(f.received_commission_cents / 100)}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                    {!row.factsPagination && row.facts.length >= 100 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="mt-2 text-xs"
                        onClick={() => {
                          apiFetch(`/api/admin/fraud?facts_driver=${row.driver_id}&page=${page}&status=${status}`)
                            .then((res) => res.json())
                            .then((res) => setData(res))
                            .catch(() => {});
                        }}
                      >
                        Parcourir l’historique complet
                      </Button>
                    )}
                    {row.factsPagination && (
                      <div className="flex items-center justify-between mt-2 pt-2 border-t border-border text-xs">
                        <Button variant="ghost" size="sm" disabled={row.factsPagination.page <= 1}
                          onClick={() => {
                            apiFetch(`/api/admin/fraud?facts_driver=${row.driver_id}&facts_page=${row.factsPagination.page - 1}&page=${page}&status=${status}`)
                              .then(r => r.json()).then(setData).catch(() => {});
                          }}>
                          Faits précédents
                        </Button>
                        <span>Page faits {row.factsPagination.page} / {Math.ceil(row.factsPagination.total / 100) || 1}</span>
                        <Button variant="ghost" size="sm" disabled={!row.factsPagination.hasMore}
                          onClick={() => {
                            apiFetch(`/api/admin/fraud?facts_driver=${row.driver_id}&facts_page=${row.factsPagination.page + 1}&page=${page}&status=${status}`)
                              .then(r => r.json()).then(setData).catch(() => {});
                          }}>
                          Faits suivants
                        </Button>
                      </div>
                    )}
                    <label className="block text-sm">
                      Décision
                      <select
                        className="input my-2 w-full"
                        value={action}
                        onChange={(e) => setAction(e.target.value)}
                      >
                        <option value="note">Note interne</option>
                        <option value="reviewing">Commencer l’examen</option>
                        <option value="dismissed">Classer sans suite</option>
                        <option value="temporary_suspension">Suspension temporaire</option>
                        <option value="permanent_suspension">Suspension définitive</option>
                        <option value="reactivate">Réactiver</option>
                      </select>
                    </label>
                    <label className="block text-sm">
                      Motif
                      <textarea
                        className="input my-2 w-full"
                        maxLength={2000}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </label>
                    <Button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => {
                        if (
                          ["temporary_suspension", "permanent_suspension", "reactivate"].includes(
                            action,
                          ) &&
                          !window.confirm("Confirmer cette décision sur le compte chauffeur ?")
                        )
                          return;
                        mutate("POST", { driverId: row.driver_id, action, reason });
                      }}
                    >
                      Enregistrer la décision
                    </Button>
                    <h3 className="mb-2 mt-4 font-semibold">Journal des décisions</h3>
                    {row.decisions.map((d) => (
                      <p key={d.id} className="mb-2 break-words text-xs">
                        {new Date(d.created_at).toLocaleString("fr-FR")} · {d.admin_id} · {d.action}{" "}
                        : {d.reason}
                      </p>
                    ))}
                  </div>
                )}
              </article>
            ))}
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                disabled={page === 1 || busy}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft /> Précédent
              </Button>
              <span>Page {page}</span>
              <Button
                variant="outline"
                disabled={!data.hasMore || busy}
                onClick={() => setPage((p) => p + 1)}
              >
                Suivant <ChevronRight />
              </Button>
            </div>
          </>
        )}
      </AdminPage>
    </AdminLayout>
  );
}
