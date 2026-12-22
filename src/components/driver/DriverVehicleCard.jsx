import { useEffect, useState } from "react";
import { Car } from "lucide-react";
import { apiFetch } from "@/lib/archive-fetch";
import { VehiclePhotos } from "@/components/FleetVehicles";
import { vehicleFacts } from "@/lib/vehicle-review";
import { VEHICLE_LABELS } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import "@/styles/fleet-desk.css";

async function call(body) {
  const res = await apiFetch("/api/drivers/me/vehicle", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Action impossible");
  return data;
}

/** Le chauffeur donne sa plaque ; StrasDrive remplit la fiche et les photos à la validation. */
export default function DriverVehicleCard({ driver }) {
  const toast = useToast();
  const [state, setState] = useState(null);
  const [plate, setPlate] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let on = true; call().then((s) => on && setState(s)).catch(() => {}); return () => { on = false; }; }, []);
  const car = state?.current, request = state?.request;
  const waiting = request?.status === "pending", refused = request?.status === "refused";
  const details = request?.status === "approved" ? request : null;
  async function send(event) {
    event.preventDefault();
    setBusy(true);
    try { setState(await call({ plate })); setPlate(""); setOpen(false); toast("Plaque envoyée en vérification", "success"); }
    catch (e) { toast(e.message, "error", 6000); }
    setBusy(false);
  }
  return <div className="card card-pad mt-4 flex-col gap-3" id="driver-vehicle">
    <div className="flex items-center justify-between">
      <h3 className="flex items-center gap-2" style={{ fontSize: "1.05rem" }}><Car size={19} /> Véhicule</h3>
      {state && <span className={`badge badge-dot ${car && !waiting ? "badge-success" : "badge-warning"}`}>{waiting ? "En vérification" : car ? "Validé" : refused ? "Refusé" : "À ajouter"}</span>}
    </div>
    {car && <>
      {details?.photos?.length > 0 && <VehiclePhotos vehicle={details} />}
      <div><strong>{`${car.make} ${car.model}`.trim()}</strong><p className="small muted">{car.plate}</p></div>
      <p className="small muted">{vehicleFacts(details?.specs) || [car.color, car.year].filter(Boolean).join(" · ")}</p>
    </>}
    {waiting && <p className="small" role="status">Plaque {request.plate} en cours de vérification. Vous serez prévenu dès qu’elle est validée.{car ? " Vous pouvez continuer à rouler avec votre véhicule actuel." : ""}</p>}
    {refused && <p className="small input-error-msg" role="alert">Plaque {request.plate} refusée : {request.reason}</p>}
    {state && (open || !(car || waiting) ? <form className="flex-col gap-3" onSubmit={send}>
      <div className="field"><label htmlFor="v-plate">Plaque d’immatriculation</label>
        <input id="v-plate" className="input" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder="AB-123-CD" maxLength={20} autoCapitalize="characters" autoComplete="off" required /></div>
      <p className="tiny muted">StrasDrive vérifie le véhicule, puis ajoute sa fiche et ses photos.</p>
      <button className="btn btn-primary" disabled={busy}>{busy ? <span className="spinner" /> : "Envoyer en vérification"}</button>
    </form> : <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>{waiting ? "Corriger la plaque" : "Changer de véhicule"}</button>)}
    <p className="tiny muted">Gamme de service : {VEHICLE_LABELS[driver?.vehicleClass || "economy"]}, attribuée par StrasDrive.</p>
  </div>;
}
