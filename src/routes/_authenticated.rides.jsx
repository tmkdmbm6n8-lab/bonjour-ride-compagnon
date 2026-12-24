import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ChevronRight, ReceiptText, Repeat2 } from "lucide-react";
import RiderLayout from "@/components/RiderLayout";
import CloseControl from "@/components/ui/CloseControl";
import MapView from "@/components/ArchiveMap";
import Receipt from "@/components/rider/Receipt";
import { money } from "@/components/ui/bits";
import Link, { useParams, useRouter } from "@/lib/archive-navigation";
import { apiFetch } from "@/lib/archive-fetch";
import { useSession } from "@/lib/archive-auth";
import { drawableRoute } from "@/lib/utils/route-display";
import { saveRideDraft } from "@/lib/ride-draft";
import "@/styles/rider-pages.css";

const ACTIVE = ["searching", "queued", "accepted", "arrived", "in_progress"];
const short = (address) => String(address || "Course StrasDrive").split(",")[0];
const amount = (ride) => money((ride.status === "completed" ? (ride.fare?.total || 0) + (ride.tip?.amount || 0) : ride.fare?.cancellationFee) || 0);
const at = (ride) => new Date(ride.completedAt || ride.createdAt);
const time = (ride) => at(ride).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

// Courses déjà lues : la page s’ouvre avec, puis se met à jour sans se voir.
let kept = { user: "", rides: null };

function RidesPage() {
  const { data: session } = useSession();
  const user = session?.user?.id || "";
  const router = useRouter();
  const [rides, setRides] = useState(kept.user === user ? kept.rides : null);
  const [live, setLive] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (next) => {
    setBusy(true); setError("");
    try {
      const res = await apiFetch(`/api/rides?page=${next}&limit=20&view=rider`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const past = (data.rides || []).filter((ride) => !ACTIVE.includes(ride.status) && ride.status !== "no_drivers");
      if (next === 1) kept = { user, rides: past };
      setRides((old) => next === 1 ? past : [...(old || []), ...past.filter((ride) => !(old || []).some((known) => known.id === ride.id))]);
      setPage(next); setMore((data.pagination?.pages || 1) > next);
    } catch (e) { setError(e.message || "Impossible de charger vos courses."); setRides((old) => old || []); }
    finally { setBusy(false); }
  }, [user]);
  useEffect(() => {
    load(1);
    apiFetch("/api/rides/active?view=rider").then((res) => res.json()).then((data) => setLive(data.ride || null)).catch(() => {});
  }, [load]);
  // La dernière course est en grand à chaque arrivée sur la page ; une seule grande à la fois.
  const big = openId || rides?.[0]?.id;
  function again(ride) {
    saveRideDraft({ pickup: ride.pickup, dropoff: ride.dropoff, pickupText: ride.pickup?.address || "", dropoffText: ride.dropoff?.address || "" });
    router.push("/dashboard");
  }
  const groups = [];
  for (const ride of rides || []) {
    const last = groups[groups.length - 1];
    if (ride.id !== big && last && !last.big) last.rides.push(ride);
    else groups.push({ key: ride.id, big: ride.id === big, rides: [ride] });
  }
  return <div className="rp">
    <div className="rp-head"><h1>Mes courses</h1><CloseControl href="/profile" label="Fermer et revenir au menu" /></div>
    {live && <Link href="/dashboard" className="rp-card" style={{ display: "flex", alignItems: "center", gap: 12, color: "#fff", textDecoration: "none", marginBottom: 11 }}><span className="rp-grow"><small className="rp-ok">Course en cours</small><b>{short(live.dropoff?.address)}</b></span><ChevronRight size={18} /></Link>}
    {rides === null && <p className="rp-empty">Chargement de vos courses…</p>}
    {error && <p role="alert" className="rp-error">{error} <button type="button" className="rp-small" onClick={() => load(page)}>Réessayer</button></p>}
    {rides?.length === 0 && !error && <div className="rp-hero"><h2 style={{ marginTop: 4 }}>Aucune course pour le moment</h2><p>Elles apparaîtront ici après votre premier trajet.</p><Link href="/dashboard" className="rp-btn white">Commander une course</Link></div>}
    {groups.map((group) => group.big ? group.rides.map((ride) => <article key={ride.id} className="rp-ride">
      {Number.isFinite(ride.pickup?.lat) && <div className="rp-mapbox still"><MapView center={ride.pickup} pickup={ride.pickup} dropoff={ride.dropoff} routeGeometry={drawableRoute(ride.route?.geometry)} fit /></div>}
      <Link href={`/rides/${ride.id}`} className="rp-ride-body" style={{ textDecoration: "none" }}><span className="rp-grow"><small>{ride.id === rides[0].id ? "Dernière course · " : ""}{at(ride).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} · {time(ride)}</small><b>{short(ride.dropoff?.address)}</b><small className={ride.status === "cancelled" ? "rp-bad" : ""}>{ride.status === "cancelled" ? "Annulée" : ride.driver?.name ? `avec ${ride.driver.name}` : "Terminée"}</small></span><b>{amount(ride)}</b><ChevronRight size={18} color="#a4a9b4" /></Link>
      <div className="rp-ride-acts"><button type="button" className="rp-btn white" onClick={() => again(ride)}><Repeat2 size={17} />Refaire ce trajet</button>{(ride.status === "completed" || ride.fare?.cancellationFee > 0) && <button type="button" className="rp-btn" onClick={() => setReceipt(ride)}><ReceiptText size={17} />Reçu</button>}</div>
    </article>) : <div key={group.key} className="rp-box">{group.rides.map((ride) => <button key={ride.id} type="button" className="rp-row" aria-expanded="false" onClick={() => setOpenId(ride.id)}>
      <span className="rp-date"><b>{at(ride).getDate()}</b><span>{at(ride).toLocaleDateString("fr-FR", { month: "short" })}</span></span>
      <span className="rp-grow"><b style={{ display: "block", whiteSpace: "nowrap" }}>{short(ride.dropoff?.address)}</b><small style={{ whiteSpace: "nowrap" }}>{time(ride)} · {short(ride.pickup?.address)}</small></span>
      <span className="rp-amount"><b>{amount(ride)}</b>{ride.status === "cancelled" && <small className="rp-bad">Annulée</small>}</span></button>)}</div>)}
    {more && <button type="button" className="rp-btn" disabled={busy} onClick={() => load(page + 1)}>{busy ? "Chargement…" : "Voir les courses plus anciennes"}</button>}
    <Receipt ride={receipt} onClose={() => setReceipt(null)} />
  </div>;
}

// Le détail d'une course (/rides/…) est une page fille : elle prend la place de la liste.
function RidesRoute() {
  return useParams().id ? <Outlet /> : <RiderLayout><RidesPage /></RiderLayout>;
}

export const Route = createFileRoute("/_authenticated/rides")({
  head: () => ({ meta: [{"title": "Activité · StrasDrive"}, {"name": "description", "content": "Retrouvez vos courses et les détails de vos trajets StrasDrive."}, {"property": "og:title", "content": "Activité · StrasDrive"}, {"property": "og:description", "content": "Retrouvez vos courses et les détails de vos trajets StrasDrive."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: RidesRoute,
});
