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
        <div className="drv-web-row">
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
        {next?.lanes?.length > 0 && <LaneRow lanes={next.lanes} />}
      </div>
      <button type="button" className="drv-web-recenter" aria-label="Recentrer la carte" onClick={onRecenter}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /><path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" /></svg>
      </button>
    </div>
  );
}

// Mêmes flèches que dans l'app : case de 24 × 30, les « left » sont le miroir des « right ».
const LANE = {
  right: "M12 28V17Q12 12 17 12H21M16.5 6.5L22 12L16.5 17.5",
  "slight right": "M12 28V18Q12 15 14 13L20 7M13 6H21V14",
  "sharp right": "M12 28V11Q12 7 15 10L20.5 16M21 9V16.5H13.5",
  uturn: "M17 28V11C17 4.5 7 4.5 7 11V18M2 13.5L7 18.5L12 13.5",
  straight: "M12 28V4.5M6 10L12 4L18 10",
};
// Voie à plusieurs directions : le virage part plus bas et plus loin, pour ne pas toucher la flèche tout droit.
const SHARED = { right: "M12 28V24Q12 19 17 19H24M20 14L25 19L20 24", "slight right": "M12 28V24Q12 22 14 20L22 12.5M16 12H23V19" };

/** Voies à prendre : en blanc, la bonne direction ; en gris, les autres. */
function LaneRow({ lanes }) {
  const good = lanes.flatMap((l, i) => (l.on ? [i + 1] : []));
  const arrow = (way, on, shared) => (
    <path key={way} d={(shared && SHARED[way.replace("left", "right")]) || LANE[way.replace("left", "right")] || LANE.straight} transform={way.includes("left") ? "matrix(-1 0 0 1 24 0)" : undefined} stroke={on ? "#fff" : "#5c5f66"} strokeWidth={on ? 3.5 : 3} />
  );
  return (
    <div className="drv-web-lanes" style={{ gap: lanes.length > 5 ? 12 : 26 }} role="img" aria-label={`Voies à prendre, en partant de la gauche : ${good.join(", ")} sur ${lanes.length}`}>
      {lanes.map((lane, i) => {
        const go = lane.on ? lane.go || lane.ways[0] : "";
        const shift = lane.ways.length > 1 ? 0 : lane.ways[0].includes("right") ? -5 : lane.ways[0].includes("left") ? 5 : 0;
        return (
          <svg key={i} width="29" height="36" viewBox="0 0 24 30" fill="none" style={{ transform: `translateX(${shift}px)` }}>
            {lane.ways.filter((w) => w !== go).map((w) => arrow(w, false, lane.ways.length > 1))}
            {go && arrow(go, true, lane.ways.length > 1)}
          </svg>
        );
      })}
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
