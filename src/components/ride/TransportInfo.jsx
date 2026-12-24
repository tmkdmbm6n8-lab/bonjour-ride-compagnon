import { memo, useEffect, useState } from "react";
import { Plane, TrainFront } from "lucide-react";
import { clock } from "@/lib/vtc-dates";
import { flightProgress } from "@/lib/vtc-transport";
import "@/styles/driver-pages.css";

/** L’avion glisse du départ jusqu’à sa place à l’ouverture, puis avance avec le temps. */
function FlightLine({ item }) {
  const { at, text } = flightProgress(item);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setShown(at || 0), 60);
    return () => clearTimeout(timer);
  }, [at]);
  return (
    <span className="fl-line">
      <span className="fl-track" aria-hidden="true" style={{ "--at": shown }}>{at !== null && <><i /><Plane size={20} /></>}</span>
      <small className={at === null ? "cancelled" : ""}>{text}</small>
    </span>
  );
}

/** Un vol ou un train : départ, arrivée, heure, voie ou porte. La même fiche pour le chauffeur et le client. */
function TransportInfo({ item }) {
  return <>
              <span className="drv-train-head">
                <span className="drv-train-icon">{item.kind === "flight" ? <Plane size={20} aria-hidden="true" /> : <TrainFront size={20} aria-hidden="true" />}</span>
                <strong>{[item.carrier, item.kind === "flight" && item.carrier ? item.number.replace(/^[A-Z0-9]{2}\s*(?=\d)/, "") : item.number].filter(Boolean).join(" ")}</strong>
                <em className={item.status === "cancelled" ? "cancelled" : item.status === "delayed" ? "delayed" : item.live && item.statusText !== "Prévu" ? "on-time" : ""}>{item.statusText}</em>
              </span>
              <span className={`drv-train-way${item.kind === "flight" ? " flight" : ""}`}>
                {["from", ...(item.kind === "flight" ? ["plane"] : []), "to"].map((end) => {
                  if (end === "plane") return <FlightLine key={end} item={item} />;
                  const here = (end === "from") === (item.direction === "departure"); // cette ligne est Strasbourg
                  const late = here && item.status !== "cancelled" && item.estimated && item.estimated !== item.scheduled;
                  const flight = item.kind === "flight";
                  const platform = flight ? item.gate : here ? item.platform : item.otherPlatform;
                  return (
                    <span key={end} className="drv-train-end">
                      <i className={end} aria-hidden="true" />
                      <span className="drv-train-city"><small>{end === "from" ? "Départ" : "Arrivée"}</small><b>{here ? "Strasbourg" : item.city || "—"}</b></span>
                      {here && <span className="drv-train-time">{late && <s>{clock(item.scheduled)}</s>}<b className={late ? "late" : ""}>{clock(late ? item.estimated : item.scheduled)}</b></span>}
                      {(!flight || (here && platform)) && <span className={`drv-train-voie${platform ? here ? " here" : "" : " none"}`}><small>{flight ? "Porte" : "Voie"}</small><b>{platform || "–"}</b></span>}
                    </span>
                  );
                })}
              </span>
  </>;
}

export default memo(TransportInfo);
