import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import AdminLayout from "@/components/AdminLayout";
import useDriverData from "@/hooks/useDriverData";
import { useSearchParams } from "@/lib/archive-navigation";

function FeedbackList({ kind }) {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useDriverData(`/api/admin/driver-feedback?kind=${kind}&page=${page}`, 15000);
  const title = kind === "report" ? "Signalements" : "Idées";

  return <div className="prose-page">
    <h1>{title}</h1>
    {error && <p role="alert">{error}</p>}
    <button type="button" className="btn btn-secondary btn-sm" onClick={reload}>Actualiser</button>
    {!data && !error && <p role="status">Chargement…</p>}
    {data?.messages?.length === 0 && <p>Aucun message pour le moment.</p>}
    {data?.messages?.map((entry) => <article key={entry.id} className="card card-pad mb-3">
      <strong>{entry.name}</strong>
      <p className="small muted">{entry.email} · {new Date(entry.created_at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}</p>
      <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{entry.message}</p>
    </article>)}
    {page > 1 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPage(page - 1)}>Précédent</button>}
    {data?.hasMore && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPage(page + 1)}>Suivant</button>}
  </div>;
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
