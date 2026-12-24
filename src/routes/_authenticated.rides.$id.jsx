import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ChevronRight, Heart, MessageCircle, ReceiptText, Repeat2 } from "lucide-react";
import RideDispute from "@/components/ride/RideDispute";
import RideSafety from "@/components/ride/RideSafety";
import Receipt from "@/components/rider/Receipt";
import CloseControl from "@/components/ui/CloseControl";
import RiderLayout from "@/components/RiderLayout";
import MapView from "@/components/ArchiveMap";
import { Avatar, money } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import Link, { useParams, useRouter } from "@/lib/archive-navigation";
import { apiFetch as fetch } from "@/lib/archive-fetch";
import { drawableRoute } from "@/lib/utils/route-display";
import { saveRideDraft } from "@/lib/ride-draft";
import "@/styles/rider-pages.css";

const hour = (at) => at ? new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "";

function RideDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const toast = useToast();
  const [ride, setRide] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const [favorite, setFavorite] = useState(null); // { current, canAdd }
  useEffect(() => {
    let ignore = false;
    fetch(`/api/rides/${id}`).then(async (res) => { if (!res.ok) throw new Error(); const data = await res.json(); if (!ignore) setRide(data.ride); }).catch(() => { if (!ignore) setNotFound(true); });
    // Le cœur n'apparaît que pour un chauffeur qui peut devenir favori.
    Promise.all([fetch("/api/riders/me/favorite").then((r) => r.json()), fetch("/api/riders/me/recent-drivers").then((r) => r.json())])
      .then(([mine, recent]) => { if (!ignore) setFavorite({ current: mine.driver?.id || null, ids: (recent.drivers || []).map((d) => d.id) }); }).catch(() => {});
    return () => { ignore = true; };
  }, [id]);
  if (notFound) return <div className="rp"><p className="rp-empty">Course introuvable.</p></div>;
  if (!ride) return <div className="rp"><p className="rp-empty">Chargement…</p></div>;
  const done = ride.status === "completed";
  const paid = done || ride.fare?.cancellationFee > 0;
  const mine = favorite?.current && favorite.current === ride.driver?.id;
  async function addFavorite() {
    if (favorite.current && !window.confirm(`Remplacer votre chauffeur favori par ${ride.driver.name} ?`)) return;
    const res = await fetch("/api/riders/me/favorite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ driverId: ride.driver.id, confirmReplacement: Boolean(favorite.current), expectedDriverId: favorite.current }) });
    const data = await res.json();
    if (!res.ok || data.error || data.requiresConfirmation) return toast(data.error || "Impossible d’ajouter ce chauffeur", "error");
    setFavorite({ ...favorite, current: ride.driver.id });
    toast(`${ride.driver.name} est votre chauffeur favori`, "success");
  }
  function again() {
    saveRideDraft({ pickup: ride.pickup, dropoff: ride.dropoff, pickupText: ride.pickup?.address || "", dropoffText: ride.dropoff?.address || "" });
    router.push("/dashboard");
  }
  return <div className="rp">
    <div className="rp-head"><h1>Votre course</h1><CloseControl onClick={() => router.back()} label="Retour aux courses" /></div>
    <div className="rp-ride"><div className="rp-mapbox still"><MapView center={ride.pickup} pickup={ride.pickup} dropoff={ride.dropoff} routeGeometry={drawableRoute(ride.route?.geometry)} fit /></div>
      <div className="rp-ride-body"><span className="rp-grow"><small>{new Date(ride.completedAt || ride.createdAt).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</small><b>{money((done ? (ride.fare?.total || 0) + (ride.tip?.amount || 0) : ride.fare?.cancellationFee) || 0)}</b></span><small className={done ? "rp-ok" : ride.status === "cancelled" ? "rp-bad" : ""} style={{ fontWeight: 600 }}>{done ? "Terminée" : ride.status === "cancelled" ? "Annulée" : "En cours"}</small></div></div>
    <div className="rp-box" style={{ marginTop: 11 }}><div className="rp-row"><span className="rp-grow"><small>Départ</small><b>{ride.pickup?.address}</b></span><small>{hour(ride.started_at)}</small></div><div className="rp-row"><span className="rp-grow"><small>Arrivée</small><b>{ride.dropoff?.address}</b></span><small>{hour(ride.completedAt)}</small></div></div>
    {ride.driver && <div className="rp-box"><div className="rp-row"><Avatar name={ride.driver.name} src={ride.driver.avatar} /><span className="rp-grow"><b>{ride.driver.name}</b><small>{[[ride.driver.vehicle?.make, ride.driver.vehicle?.model].filter(Boolean).join(" "), ride.rating?.byRider ? `votre note ${ride.rating.byRider} ★` : ""].filter(Boolean).join(" · ")}</small></span>
      {done && (mine || favorite?.ids.includes(ride.driver.id)) && <button type="button" className="rp-round" disabled={mine} onClick={addFavorite} aria-label={mine ? "Votre chauffeur favori" : "Ajouter en favori"}><Heart size={19} fill={mine ? "currentColor" : "none"} /></button>}</div></div>}
    <div className="rp-box">
      {paid && <button type="button" className="rp-row" onClick={() => setReceipt(true)}><ReceiptText size={20} /><span className="rp-grow"><b>Reçu et facture</b></span><ChevronRight size={18} /></button>}
      <Link href={`/contact?topic=ride_issue&ride=${encodeURIComponent(ride.id)}`} className="rp-row"><MessageCircle size={20} /><span className="rp-grow"><b>Objet oublié ou question</b></span><ChevronRight size={18} /></Link>
    </div>
    {done && <div style={{ marginTop: 11 }}><RideDispute key={`dispute-${ride.id}`} ride={ride} /></div>}
    <div style={{ marginTop: 11 }}><RideSafety ride={ride} /></div>
    <button type="button" className="rp-btn white" onClick={again}><Repeat2 size={18} />Refaire ce trajet</button>
    <Receipt ride={receipt ? ride : null} onClose={() => setReceipt(false)} />
  </div>;
}

export const Route=createFileRoute('/_authenticated/rides/$id')({head:()=>({meta:[{title:"Détail de course · StrasDrive"},{name:'description',content:"StrasDrive — détail de course, service de mise en relation VTC et tarifs en euros."},{property:'og:title',content:"Détail de course · StrasDrive"},{property:'og:description',content:"StrasDrive — détail de course, service de mise en relation VTC et tarifs en euros."},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:() => <RiderLayout><RideDetailPage/></RiderLayout>});
