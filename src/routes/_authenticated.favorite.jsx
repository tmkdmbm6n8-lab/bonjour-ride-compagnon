import { createFileRoute } from "@tanstack/react-router";
import { CalendarDays, Car, ChevronRight, Heart, HeartOff, ScanLine } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import RiderLayout from "@/components/RiderLayout";
import FavoriteQrScanner from "@/components/private-clients/FavoriteQrScanner";
import FavoriteStatus, { useFavoriteLive } from "@/components/rider/FavoriteStatus";
import { Avatar } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import Link from "@/lib/archive-navigation";
import { apiFetch } from "@/lib/archive-fetch";
import "@/styles/rider-pages.css";

const MapView = lazy(() => import("@/components/maps/MapView"));
const stars = (value) => Number(value).toFixed(2).replace(".", ",");
const STEPS = [["Trouvez-le", "Scannez son QR code, ou choisissez-le après une course."], ["Commandez", "Il s’affiche en haut, avec son temps d’arrivée."], ["Il reçoit la course en premier", "S’il ne répond pas, un autre chauffeur arrive."]];

async function json(path, options) {
  const res = await apiFetch(path, options);
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || "Opération impossible. Réessayez.");
  return data;
}

function Chosen({ driver, onScan, onRemoved }) {
  const toast = useToast();
  const [near, setNear] = useState(null);
  const [busy, setBusy] = useState(false);
  // La position du client ne sert qu'au temps d'approche ; sans autorisation, seul l'état s'affiche.
  useEffect(() => {
    navigator.permissions?.query({ name: "geolocation" }).then((state) => {
      if (state.state === "granted") navigator.geolocation.getCurrentPosition(({ coords }) => setNear({ lat: coords.latitude, lng: coords.longitude }), () => {});
    }).catch(() => {});
  }, []);
  const live = useFavoriteLive(driver.id, near);
  const position = live?.status === "online" ? live.position : null;
  const car = [driver.vehicle?.make, driver.vehicle?.model, driver.vehicle?.color].filter(Boolean).join(" ");
  const free = live?.availability === "available";
  async function remove() {
    if (busy || !window.confirm("Retirer ce chauffeur de vos favoris ? Il en sera informé.")) return;
    setBusy(true);
    try { await json("/api/riders/me/favorite", { method: "DELETE" }); toast("Chauffeur retiré de vos favoris", "info"); onRemoved(); }
    catch (e) { toast(e.message, "error"); setBusy(false); }
  }
  return <>
    <div className="rp-card">
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        <Avatar name={driver.name || ""} src={driver.avatar || ""} size="lg" />
        <div className="rp-grow"><b style={{ fontSize: 20 }}>{driver.name || "Votre chauffeur"}</b><small>{[Number.isFinite(driver.rating) ? `★ ${stars(driver.rating)}` : "", car].filter(Boolean).join(" · ")}</small><FavoriteStatus live={live} /></div>
        <Heart size={24} fill="currentColor" aria-hidden="true" />
      </div>
      <div className="rp-nums"><div><b>{driver.completedTogether || 0}</b><small>course{driver.completedTogether > 1 ? "s" : ""} ensemble</small></div><div><b>{driver.yourRating ? `${driver.yourRating} ★` : "–"}</b><small>votre note</small></div></div>
      <Link href="/dashboard?favorite=1" className="rp-btn white" aria-disabled={!free} style={free ? undefined : { opacity: 0.5, pointerEvents: "none" }}><Car size={19} />Commander avec {driver.name?.split(" ")[0] || "lui"}</Link>
    </div>
    {position && <div className="rp-ride" style={{ marginTop: 11 }}><div className="rp-mapbox" style={{ height: 200 }}><Suspense fallback={null}><MapView center={position} followPosition={position} drivers={[{ id: driver.id, location: position }]} /></Suspense></div></div>}
    <div className="rp-box" style={{ marginTop: 14 }}>
      <Link href="/transport" className="rp-row"><CalendarDays size={20} /><span className="rp-grow"><b>Réserver pour plus tard</b></span><ChevronRight size={18} /></Link>
      <button type="button" className="rp-row" onClick={onScan}><ScanLine size={20} /><span className="rp-grow"><b>Changer de chauffeur favori</b></span><ChevronRight size={18} /></button>
      <button type="button" className="rp-row rp-bad" disabled={busy} onClick={remove}><HeartOff size={20} /><span className="rp-grow"><b>Retirer des favoris</b></span></button>
    </div>
  </>;
}

function FavoritePage() {
  const toast = useToast();
  const [scanner, setScanner] = useState(false);
  const [state, setState] = useState({ loading: true, driver: null, error: "" });
  const [recent, setRecent] = useState(null);
  const [adding, setAdding] = useState("");
  const load = useCallback(async () => {
    try {
      const { driver } = await json("/api/riders/me/favorite");
      setState({ loading: false, driver, error: "" });
      if (!driver) json("/api/riders/me/recent-drivers").then(setRecent).catch(() => setRecent({ drivers: [] }));
    } catch (e) { setState({ loading: false, driver: null, error: e.message }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  async function add(driver) {
    setAdding(driver.id);
    try { await json("/api/riders/me/favorite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ driverId: driver.id }) }); toast(`${driver.name} est votre chauffeur favori`, "success"); await load(); }
    catch (e) { toast(e.message, "error"); }
    finally { setAdding(""); }
  }
  return <div className="rp">
    <div className="rp-head"><h1>Chauffeur favori</h1></div>
    {state.loading ? <p className="rp-empty" role="status">Chargement…</p> : state.error ? <div className="rp-card" role="alert"><p style={{ margin: 0 }}>{state.error}</p><button type="button" className="rp-btn" onClick={load}>Réessayer</button></div>
      : state.driver ? <Chosen key={state.driver.id} driver={state.driver} onScan={() => setScanner(true)} onRemoved={load} /> : <>
        <div className="rp-hero"><div className="rp-ring"><Heart size={34} /></div><h2>Gardez votre chauffeur préféré</h2><p>Choisissez-le en commandant : il reçoit la course en premier.</p>
          <button type="button" className="rp-btn white" onClick={() => setScanner(true)}><ScanLine size={19} />Scanner son QR code</button></div>
        {recent?.drivers.length > 0 ? <><h2 className="rp-title">Vos derniers chauffeurs</h2><div className="rp-box">{recent.drivers.map((driver) => <div key={driver.id} className="rp-row">
          <Avatar name={driver.name} src={driver.avatar} /><span className="rp-grow"><b>{driver.name}</b><small>{[driver.rating ? `★ ${stars(driver.rating)}` : "", new Date(driver.lastAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }), driver.rides > 1 ? `${driver.rides} courses` : ""].filter(Boolean).join(" · ")}</small></span>
          <button type="button" className="rp-round" disabled={Boolean(adding)} onClick={() => add(driver)} aria-label={`Ajouter ${driver.name} en favori`}><Heart size={18} /></button></div>)}</div></>
          : recent && <><h2 className="rp-title">Comment ça marche</h2><div className="rp-box rp-steps">{STEPS.map(([title, text], i) => <div key={title} className="rp-step"><i>{i + 1}</i><div><b>{title}</b><small>{text}</small></div></div>)}</div></>}
      </>}
    {scanner && <FavoriteQrScanner onClose={() => { setScanner(false); load(); }} />}
  </div>;
}

export const Route = createFileRoute("/_authenticated/favorite")({
  head: () => ({
    meta: [
      { title: "Chauffeur favori · StrasDrive" },
      { name: "description", content: "StrasDrive — votre chauffeur favori, ses informations et vos courses ensemble." },
      { property: "og:title", content: "Chauffeur favori · StrasDrive" },
      { property: "og:description", content: "StrasDrive — votre chauffeur favori, ses informations et vos courses ensemble." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <RiderLayout>
      <FavoritePage />
    </RiderLayout>
  ),
});
