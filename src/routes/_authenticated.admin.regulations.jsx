import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Scale, BookOpenCheck, FileWarning, CalendarClock } from "lucide-react";
import AdminLayout from "@/components/AdminLayout";
import AdminPage from "@/components/admin/AdminPage";
import { apiFetch as fetch } from "@/lib/archive-fetch";
import { Loading } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { VTC_RULES } from "@/lib/vtc-vehicle-rules";

const date = (iso) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" }) : "jamais");
const pending = (s) => s.changed_at && !s.reviewed_at;

function RegulationsPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const request = useCallback(async (body) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/regulations", body ? { method: "POST", body: JSON.stringify(body) } : {});
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Action impossible");
      setData(result);
      if (body?.action === "check") toast("Vérification terminée", "success");
    } catch (e) { toast(e.message, "error"); setData((d) => d || { ready: false, sources: [] }); }
    finally { setBusy(false); }
  }, [toast]);
  useEffect(() => { request(); }, [request]);
  const sources = data?.sources || [];
  const last = sources.map((s) => s.checked_at).filter(Boolean).sort().pop();
  return (
    <AdminLayout>
      <AdminPage accent="#a78bfa" eyebrow="SÉCURITÉ" icon={Scale} title="Réglementation VTC"
        subtitle="Vérifiée le 1er de chaque mois. Vous recevez une notification et un e-mail si une page officielle change."
        actions={<button className="btn btn-primary" disabled={busy || !data?.ready} onClick={() => request({ action: "check" })}>{busy ? "Vérification…" : "Vérifier maintenant"}</button>}
        kpis={data && [
          { label: "Changements à lire", value: sources.filter(pending).length, icon: FileWarning, tone: "amber" },
          { label: "Pages suivies", value: sources.length, icon: BookOpenCheck, tone: "cyan" },
          { label: "Dernière vérification", value: last ? new Date(last).toLocaleDateString("fr-FR") : "—", icon: CalendarClock, tone: "violet" },
        ]}>
        {!data ? <Loading /> : <div className="flex-col gap-4">
          {!data.ready && <p role="alert" className="input-error-msg">La veille n’est pas encore activée dans la base de données.</p>}
          <section className="card card-pad">
            <h2>Normes appliquées aux véhicules</h2>
            <p>{VTC_RULES.minSeats} à {VTC_RULES.maxSeats} places · moins de {VTC_RULES.maxAgeYears} ans · {VTC_RULES.minDoors} portes au moins · 4,50 m × 1,70 m au moins · {VTC_RULES.minPowerKw} kW au moins.</p>
            <p className="small muted">Hybrides et électriques : seul le nombre de places est exigé. Arrêté du 26 mars 2015 modifié le 16 novembre 2023. Un changement détecté ne modifie pas ces normes tout seul : elles restent à mettre à jour après lecture.</p>
          </section>
          {sources.map((s) => <article className="card card-pad flex-col gap-2" key={s.id}>
            <div className="flex wrap justify-between items-center gap-2">
              <div><strong>{s.title}</strong><p className="small muted">{s.kind} · vérifiée : {date(s.checked_at)}{s.changed_at && ` · dernier changement : ${date(s.changed_at)}`}</p></div>
              <span className={pending(s) || s.ok === false ? "fleet-warn" : "fleet-ok"}>{pending(s) ? "Changement à lire" : s.ok === false ? "Page illisible" : s.checked_at ? "À jour" : "Pas encore vérifiée"}</span>
            </div>
            {s.ok === false && <p className="small muted">Ouvrez la page pour la vérifier vous-même ({s.error}).</p>}
            {pending(s) && <details open><summary>Ce qui a changé</summary>
              {(s.added || []).map((l) => <p key={"a" + l}><strong>Ajouté :</strong> {l}</p>)}
              {(s.removed || []).map((l) => <p key={"r" + l} className="muted"><strong>Retiré :</strong> {l}</p>)}
            </details>}
            <div className="flex wrap gap-2">
              <a className="btn btn-secondary" href={s.url} target="_blank" rel="noreferrer">Ouvrir la page officielle</a>
              {pending(s) && <button className="btn btn-primary" disabled={busy} onClick={() => request({ action: "review", id: s.id })}>Marquer comme lu</button>}
            </div>
          </article>)}
        </div>}
      </AdminPage>
    </AdminLayout>
  );
}

export const Route = createFileRoute("/_authenticated/admin/regulations")({ component: RegulationsPage });
