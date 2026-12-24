import { ArrowUp, ArrowUpLeft, ArrowUpRight, CornerUpLeft, CornerUpRight, Flag, MessageCircle, Navigation, RotateCcw, Undo2 } from "lucide-react";
import { Avatar } from "@/components/ui/bits";
import { passengerDisplayName } from "@/lib/passenger-name";

const ICON = { left: CornerUpLeft, right: CornerUpRight, "slight-left": ArrowUpLeft, "slight-right": ArrowUpRight, straight: ArrowUp, uturn: Undo2, roundabout: RotateCcw, arrive: Flag };

/** Site : bandeau du haut pendant une course, comme celui de l'app (consigne, chat et fiche du client). */
export default function WebRideBanner({ next, stage, target, rider, unread, onChat, onProfile, onRecenter }) {
  const Icon = (next && ICON[next.icon]) || Navigation;
  return (
    <div className="drv-web-top">
      <div className="drv-web-banner">
        <Icon size={34} strokeWidth={2.6} color="#fff" aria-hidden="true" />
        <div className="drv-web-turn" aria-live="polite">
          <strong>{next?.arrive ? target : next?.street || stage}</strong>
          {next && <span>{[next.distance, next.exit].filter(Boolean).join(" · ")}</span>}
        </div>
        <button type="button" className="drv-web-round" aria-label="Chat avec le passager" onClick={onChat}>
          <MessageCircle size={21} />
          {unread > 0 && <span className="drv-b-badge">{unread}</span>}
        </button>
        <button type="button" className="drv-web-round" aria-label="Informations du passager" onClick={onProfile}>
          <Avatar name={passengerDisplayName(rider?.name)} src={rider?.avatar} />
        </button>
      </div>
      <button type="button" className="drv-web-recenter" aria-label="Recentrer la carte" onClick={onRecenter}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /><path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" /></svg>
      </button>
    </div>
  );
}

/** Limitation : languette noire au bord gauche ; seule l'écriture passe au rouge des panneaux quand on roule trop vite. */
export function WebSpeedLimit({ limit, speed }) {
  if (!limit) return null;
  const fast = Number.isFinite(speed) && speed * 3.6 > limit + 3;
  return (
    <div className={`drv-web-limit${fast ? " fast" : ""}`} role="img" aria-label={`Limitation ${limit} kilomètres heure${fast ? ", vous roulez trop vite" : ""}`}>
      <strong>{limit}</strong><span>km/h</span>
    </div>
  );
}
