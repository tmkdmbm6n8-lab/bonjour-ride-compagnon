import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Armchair, Banknote, Check, ChevronRight, Coins, Navigation, PawPrint, Star, UserRound, Users } from "lucide-react";
import DriverLayout from "@/components/DriverLayout";
import PageHead from "@/components/driver/PageHead";
import NavAppIcon from "@/components/driver/NavAppIcon";
import Modal from "@/components/ui/Modal";
import { apiFetch as fetch } from "@/lib/archive-fetch";
import { NAV_APPS, NAV_NOTE, getNavApp, setNavApp } from "@/lib/navigation";
import { DEFAULT_TRIP_PREFS, MIN_PAY_PER_KM_OPTIONS, MIN_RIDER_RATING_OPTIONS } from "@/lib/vtc-trip-prefs";

const CLASSES = { economy: ["Go", UserRound], comfort: ["Comfort", Armchair], pet: ["Pet", PawPrint], xl: ["XL", Users] };
const num = (value, digits) => value.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const LIMITS = {
  rating: { key: "minRiderRating", title: "Note minimale du client", free: "Toutes", options: MIN_RIDER_RATING_OPTIONS, show: (v) => num(v, 1), note: "Un nouveau client, avec moins de 3 notes, reste toujours proposé." },
  pay: { key: "minPayPerKm", title: "Gain minimum", free: "Libre", options: MIN_PAY_PER_KM_OPTIONS, show: (v) => `${num(v, 2)} € / km`, note: "Commission déduite, trajet jusqu’au client compris. Plus c’est haut, moins vous recevez de courses." },
};

function Switch({ on, label, disabled, onChange }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="dp-switch" onClick={onChange}><i /></button>;
}

function PreferencesPage() {
  const [driver, setDriver] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [open, setOpen] = useState(null), [gps, setGps] = useState(null);
  useEffect(() => {
    let alive = true;
    setGps(getNavApp());
    fetch("/api/drivers/me").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => alive && setDriver(d.driver)).catch(() => alive && setError("Impossible de charger vos préférences."));
    return () => { alive = false; };
  }, []);
  async function save(path, body) {
    setBusy(true); setError("");
    try {
      const res = await fetch(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setDriver(data.driver);
    } catch (e) { setError(e.message || "Impossible d’enregistrer. Réessayez."); } finally { setBusy(false); }
  }
  const setPrefs = (patch) => save("/api/drivers/me/preferences", { tripPrefs: patch });
  if (!driver) return <main className="rp drv-rp"><PageHead title="Préférences" /><p className={error ? "rp-bad" : "rp-note"} role="status">{error || "Chargement…"}</p></main>;
  const prefs = driver.tripPrefs || DEFAULT_TRIP_PREFS, own = driver.vehicleClass || "economy", accepted = driver.acceptsClasses || [];
  const [ownName, OwnIcon] = CLASSES[own] || CLASSES.economy;
  const limit = LIMITS[open];
  return <main className="rp drv-rp">
    <PageHead title="Préférences" />
    <p className="dp-family">Courses que je reçois</p>
    <div className="rp-box">
      <div className="rp-row"><OwnIcon size={20} /><span className="rp-grow"><b>{ownName}</b><small>Votre gamme</small></span><b className="rp-ok dp-always">Toujours</b></div>
      {(driver.lowerClasses || []).map((cls) => { const [name, Icon] = CLASSES[cls] || [cls, UserRound], on = accepted.includes(cls); return <div className="rp-row" key={cls}><Icon size={20} /><b className="rp-grow">{name}</b><Switch on={on} label={`Courses ${name}`} disabled={busy} onChange={() => save("/api/drivers/me/classes", { acceptsClasses: on ? accepted.filter((c) => c !== cls) : [...accepted, cls] })} /></div>; })}
    </div>
    <p className="dp-family">Paiement</p>
    <div className="rp-box"><div className="rp-row"><Banknote size={20} /><b className="rp-grow">Espèces</b><Switch on={prefs.acceptCash} label="Accepter les espèces" disabled={busy} onChange={() => setPrefs({ acceptCash: !prefs.acceptCash })} /></div></div>
    <p className="dp-family">Navigation</p>
    <div className="rp-box"><button type="button" className="rp-row" onClick={() => setOpen("gps")}><Navigation size={20} /><b className="rp-grow">Application GPS</b><small>{NAV_APPS[gps] || "StrasDrive"}</small><ChevronRight size={18} /></button></div>
    <p className="dp-family">Mes limites</p>
    <div className="rp-box">{[["rating", Star], ["pay", Coins]].map(([id, Icon]) => { const item = LIMITS[id], value = prefs[item.key]; return <button type="button" className="rp-row" key={id} onClick={() => setOpen(id)}><Icon size={20} /><b className="rp-grow">{item.title}</b><small>{value == null ? item.free : item.show(value)}</small><ChevronRight size={18} /></button>; })}</div>
    {error && <p role="alert" className="rp-bad">{error}</p>}
    <p className="gd-note">Enregistré automatiquement</p>
    <Modal open={Boolean(limit)} onClose={() => setOpen(null)} title={limit?.title || ""} portal>{limit && <div className="rp-modal">
      <div className="dp-chips">{[null, ...limit.options].map((value) => <button type="button" key={String(value)} aria-pressed={(prefs[limit.key] ?? null) === value} onClick={() => { void setPrefs({ [limit.key]: value }); setOpen(null); }}>{value == null ? limit.free : limit.show(value).replace(" € / km", " €")}</button>)}</div>
      <p className="gd-note">{limit.note}</p>
    </div>}</Modal>
    <Modal open={open === "gps"} onClose={() => setOpen(null)} title="Application GPS" portal><div className="rp-modal">
      {[null, ...Object.keys(NAV_APPS)].map((app) => <button type="button" key={app || "none"} className="nav-choice" aria-pressed={gps === app} onClick={() => { setNavApp(app); setGps(app); setOpen(null); }}>
        {app ? <NavAppIcon app={app} size={42} /> : <span className="nav-own"><Navigation size={22} /></span>}
        <span className="rp-grow"><b>{app ? NAV_APPS[app] : "StrasDrive seulement"}</b><small>{app ? "Un bouton en plus en course" : "La carte intégrée"}</small></span>
        {gps === app && <Check size={22} />}
      </button>)}
      <p className="gd-note">{NAV_NOTE}</p>
    </div></Modal>
  </main>;
}

export const Route = createFileRoute("/_authenticated/driver/preferences")({
  head: () => ({
    meta: [
      { title: "Préférences de conduite · StrasDrive" },
      {
        name: "description",
        content: "Choisissez les courses StrasDrive que vous recevez : gammes, espèces, note du passager et gain minimum.",
      },
      { property: "og:title", content: "Préférences de conduite · StrasDrive" },
      {
        property: "og:description",
        content: "Choisissez les courses StrasDrive que vous recevez : gammes, espèces, note du passager et gain minimum.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <DriverLayout>
      <PreferencesPage />
    </DriverLayout>
  ),
});
