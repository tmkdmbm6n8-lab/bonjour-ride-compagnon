import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import AdminLayout from "@/components/AdminLayout";
import useDriverData from "@/hooks/useDriverData";
import { useSearchParams } from "@/lib/archive-navigation";
import { Lightbulb, Flag, RefreshCw, MessageSquare, CalendarDays } from "lucide-react";
import AdminPage, { num } from "@/components/admin/AdminPage";
import SupportConversation from "@/components/admin/SupportConversation";
import { Avatar } from "@/components/ui/bits";

function FeedbackList({ kind }) {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useDriverData(`/api/admin/driver-feedback?kind=${kind}&page=${page}`, 15000);
  const title = kind === "report" ? "Signalements" : "Idées";

  const list = data?.messages || [];
  const week = list.filter((m) => Date.now() - new Date(m.created_at).getTime() < 7 * 864e5).length;
  const report = kind === "report";
  return <AdminPage accent={report ? "#fb923c" : "#facc15"} narrow eyebrow="CHAUFFEURS" icon={report ? Flag : Lightbulb} title={report ? "Les signalements des chauffeurs." : "Les idées des chauffeurs."}
    subtitle={report ? "Problèmes remontés depuis l’application chauffeur" : "Suggestions envoyées depuis l’application chauffeur"}
    actions={<button type="button" className="btn btn-secondary btn-sm" onClick={reload}><RefreshCw size={14} /> Actualiser</button>}
    kpis={[
      { label: "Sur cette page", value: num(data ? list.length : null), icon: MessageSquare, tone: report ? "red" : "gold", hint: `Page ${page}` },
      { label: "Ces 7 derniers jours", value: num(data ? week : null), icon: CalendarDays, tone: "cyan", hint: "Parmi les messages affichés" },
    ]}>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Chargement…</p>}
    {data && list.length === 0 && <div className="card card-pad"><p className="muted">Aucun message pour le moment.</p></div>}
    {list.map((entry) => <article key={entry.id} className="card card-pad">
      <div className="flex items-center gap-3 mb-3">
        <Avatar name={entry.name} size="sm" />
        <div className="flex-1" style={{ minWidth: 0 }}><strong>{entry.name}</strong>
          <p className="tiny muted">{entry.email} · {new Date(entry.created_at).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "medium", timeStyle: "short" })}</p></div>
        {entry.status === "resolved" && <span className="badge badge-success">Répondu</span>}
      </div>
      <SupportConversation row={entry} onSent={reload} />
    </article>)}
    <div className="flex gap-2 justify-center">
      {page > 1 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPage(page - 1)}>Précédent</button>}
      {data?.hasMore && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPage(page + 1)}>Suivant</button>}
    </div>
  </AdminPage>;
}

function DriverFeedbackPage() {
  const kind = useSearchParams().get("kind") === "report" ? "report" : "idea";
  return <AdminLayout><FeedbackList key={kind} kind={kind} /></AdminLayout>;
}

export const Route = createFileRoute("/_authenticated/admin/driver-feedback")({
  head: () => ({ meta: [
    { title: "Retours chauffeurs · StrasDrive" },
    { name: "description", content: "Administration des idées et signalements des chauffeurs StrasDrive." },
    { property: "og:title", content: "Retours chauffeurs · StrasDrive" },
    { property: "og:description", content: "Administration des idées et signalements des chauffeurs StrasDrive." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: DriverFeedbackPage,
});
