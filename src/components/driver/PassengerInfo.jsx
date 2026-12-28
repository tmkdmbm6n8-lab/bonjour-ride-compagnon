import { Fragment, useState } from "react";
import Modal from "@/components/ui/Modal";
import { Avatar } from "@/components/ui/bits";
import { passengerDisplayName } from "@/lib/passenger-name";

export default function PassengerInfo({ ride, open: controlledOpen = undefined, onClose = undefined, hideButton = false }) {
  const [innerOpen, setInnerOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : innerOpen;
  const setOpen = (value) => {
    if (controlled) {
      if (!value) onClose?.();
    } else setInnerOpen(value);
  };
  const rider = ride.rider || {};
  const name = passengerDisplayName(rider.name);
  const rating = `${(Number.isFinite(rider.rating) ? rider.rating : 5).toFixed(2).replace(".", ",")}${rider.ratingCount === 0 ? " · Nouveau" : ""}`;
  return (
    <>
      {!hideButton && (
        <button
          type="button"
          className="drv-client-meta drv-passenger-info-button"
          onClick={() => setOpen(true)}
          aria-label={`Informations du passager ${name}`}
        >
          <span className="drv-client-avatar">
            <Avatar name={name} src={rider.avatar} />
          </span>
          <span>
            <span className="drv-client-name">{name}</span>
            <span className="drv-client-rating">★ {rating}</span>
          </span>
        </button>
      )}
      <Modal
        portal
        keyboardSafe
        sheetOnMobile={false}
        open={open}
        onClose={() => setOpen(false)}
        title="Informations du passager"
      >
        <div className="passenger-info-profile">
          <Avatar name={name} src={rider.avatar} size="lg" />
          <strong>{name}</strong>
          <span>★ {rating}</span>
        </div>
        <dl className="passenger-info-details">
          {rider.phone?.trim() && (
            <>
              <dt>Téléphone</dt>
              <dd>
                <a href={`tel:${rider.phone}`}>{rider.phone}</a>
              </dd>
            </>
          )}
          <dt>Prise en charge</dt>
          <dd>{ride.pickup?.address || "Non renseignée"}</dd>
          {(ride.stops || []).map((stop) => <Fragment key={stop.index}><dt>Arrêt</dt><dd>{stop.address}</dd></Fragment>)}
          <dt>Destination</dt>
          <dd>{ride.dropoff?.address || "Non renseignée"}</dd>
        </dl>
      </Modal>
    </>
  );
}
