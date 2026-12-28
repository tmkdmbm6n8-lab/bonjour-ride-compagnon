import Modal from "@/components/ui/Modal";
import ReceiptDownload from "@/components/ride/ReceiptDownload";
import InvoiceRequest from "@/components/ride/InvoiceRequest";
import { money } from "@/components/ui/bits";
import { paymentMethodLabel } from "@/lib/vtc-pricing";

/** Lignes du prix, dans l'ordre où elles s'additionnent. */
export function receiptLines(ride) {
  const fare = ride?.fare || {};
  if (ride?.status !== "completed") return fare.cancellationFee > 0 ? [["Frais d’annulation", fare.cancellationFee]] : [];
  return [
    ["Prise en charge", fare.baseFare], ["Distance", fare.distanceFare], ["Durée", fare.timeFare], ["Application du prix minimum", fare.minimumFareSupplement],
    ["Supplément", fare.supplement], ["Majoration", fare.surgeFare], ["Frais de réservation", fare.bookingFee], ["Complément rémunération minimale chauffeur", fare.driverFloorSupplement],
    ["Attente à la prise en charge", fare.pickupWaiting?.amount], ["Arrêt ajouté", fare.stopExtra], ["Attente à l’arrêt", fare.stopWaiting], ["Remise", fare.discount > 0 ? -fare.discount : 0], ["Pourboire", ride.tip?.amount],
  ].filter(([, value]) => Number(value));
}

export default function Receipt({ ride, onClose }) {
  return <Modal portal open={Boolean(ride)} onClose={onClose} title="Reçu" maxWidth={480}>
    {ride && <div className="rp-modal">
      <small>{new Date(ride.completedAt || ride.createdAt).toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "short" })}</small>
      <p className="rp-big">{money((ride.status === "completed" ? (ride.fare?.total || 0) + (ride.tip?.amount || 0) : ride.fare?.cancellationFee) || 0)}</p>
      <small>{paymentMethodLabel(ride.payment?.method)}{ride.payment?.last4 ? ` •••• ${ride.payment.last4}` : ""}{ride.driver?.name ? ` · avec ${ride.driver.name}` : ""}</small>
      <div className="rp-box" style={{ marginTop: 14 }}><div className="rp-row"><span className="rp-grow"><small>Départ</small><b>{ride.pickup?.address}</b></span></div>{(ride.stops || []).map((stop) => <div key={stop.index} className="rp-row"><span className="rp-grow"><small>Arrêt</small><b>{stop.address}</b></span></div>)}<div className="rp-row"><span className="rp-grow"><small>Arrivée</small><b>{ride.dropoff?.address}</b></span></div></div>
      <div className="rp-box">{receiptLines(ride).map(([label, value]) => <div key={label} className="rp-row" style={{ minHeight: 44, padding: "4px 0" }}><span className="rp-grow">{label}</span><b>{money(value)}</b></div>)}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 9, marginTop: 14 }}><ReceiptDownload ride={ride} /><InvoiceRequest key={ride.id} ride={ride} /></div>
    </div>}
  </Modal>;
}
