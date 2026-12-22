import { useState } from "react";
import { Circle, Loader2, LocateFixed, MapPin } from "lucide-react";
import PlaceSearch from "@/components/maps/PlaceSearch";
import { apiFetch } from "@/lib/archive-fetch";

/** Départ et arrivée l'un sous l'autre. Chaque valeur : { text, point }. */
export default function TripFields({ from, to, onFrom, onTo, onError, bias, autoFocus = false }) {
  const [locating, setLocating] = useState(false);
  function locate() {
    if (!navigator.geolocation) { onError?.("La localisation n’est pas disponible sur cet appareil."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const point = { lat: coords.latitude, lng: coords.longitude };
      let address = "Position actuelle";
      try {
        const res = await apiFetch(`/api/geo/search?reverse=1&lat=${point.lat}&lng=${point.lng}`);
        address = (await res.json()).results?.[0]?.address || address;
      } catch { /* Le libellé générique suffit. */ }
      onFrom({ text: address, point: { ...point, address } });
      setLocating(false);
    }, () => { setLocating(false); onError?.("Impossible d’obtenir votre position. Autorisez la localisation."); }, { enableHighAccuracy: true, timeout: 10000 });
  }
  return (
    <div className="rp-route">
      <div className="rp-route-line" aria-hidden="true"><i /><u /><s /></div>
      <div className="rp-route-fields">
        <div>
          <PlaceSearch value={from.text} committedValue={from.point?.address} placeholder="Lieu de départ" icon={Circle} bias={bias}
            onChangeText={(text) => onFrom({ text, point: null })} onSelect={(point) => onFrom({ text: point.address, point })} />
          <button type="button" className="rp-locate" onClick={locate} disabled={locating} aria-label="Partir de ma position">
            {locating ? <Loader2 size={19} className="spin" /> : <LocateFixed size={19} />}
          </button>
        </div>
        <div>
          <PlaceSearch value={to.text} committedValue={to.point?.address} placeholder="Où allez-vous ?" icon={MapPin} bias={bias} autoFocus={autoFocus}
            onChangeText={(text) => onTo({ text, point: null })} onSelect={(point) => onTo({ text: point.address, point })} />
        </div>
      </div>
    </div>
  );
}
export const EMPTY_PLACE = { text: "", point: null };
