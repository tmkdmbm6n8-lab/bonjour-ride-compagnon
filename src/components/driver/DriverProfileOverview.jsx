import { useState } from "react";
import { Award, ChevronRight, CircleCheck, Lock, UserRound } from "lucide-react";
import Link from "@/lib/archive-navigation";
import { Avatar } from "@/components/ui/bits";
import useDriverData from "@/hooks/useDriverData";
import DriverBadge from "./DriverBadge";
import DriverRatings from "./DriverRatings";
import PageHead from "./PageHead";
import { currentAndNextBadge } from "@/lib/driver-achievements";

const count = (value) => Number(value || 0).toLocaleString("fr-FR");

/** Mon profil : le badge obtenu en haut à droite, trois chiffres, les sept distinctions. */
export default function DriverProfileOverview({ onBack }) {
  const { data, error, reload } = useDriverData("/api/drivers/me/achievements", 0);
  const [ratings, setRatings] = useState(false);
  if (ratings) return <DriverRatings onBack={() => setRatings(false)} />;
  if (!data) return <main className="rp drv-rp"><PageHead title="Mon profil" onBack={onBack} />{error ? <><p role="alert" className="rp-bad">{error}</p><button type="button" className="rp-btn" onClick={reload}>Réessayer</button></> : <p className="rp-note">Chargement…</p>}</main>;
  const { badges, count: stars } = data.achievements;
  const { current, next } = currentAndNextBadge(badges);
  return <main className="rp drv-rp">
    <div className="pf-top">
      <div className="rp-grow"><PageHead title="Mon profil" onBack={onBack} />
        <div className="pf-who"><Avatar name={data.name} src={data.avatar} size="md" /><div><b>{data.name}</b><small>{data.vehicle?.make} {data.vehicle?.model}</small>{data.memberSince && <small>Depuis {new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(new Date(data.memberSince))}</small>}</div></div>
      </div>
      {current ? <div className="pf-badge"><DriverBadge badge={current} /></div> : <div className="pf-badge empty" aria-label="Pas encore de badge"><Award size={28} /></div>}
    </div>
    <div className="rp-box pf-nums">
      <button type="button" onClick={() => setRatings(true)}><b>{data.rating.average == null ? "—" : data.rating.average.toFixed(2).replace(".", ",")}</b><small>note</small></button>
      <div><b>{count(data.completedTrips)}</b><small>courses</small></div>
      <div><b>{count(stars)}</b><small>étoiles</small></div>
    </div>
    <h2 className="rp-title">Vos distinctions</h2>
    <div className="rp-box">{badges.map((badge) => <div className={`rp-row pf-row${badge.earned ? "" : " off"}`} key={badge.threshold}>
      <DriverBadge badge={badge} size={46} /><span className="rp-grow"><b>{badge.name}</b><small>{count(badge.threshold)} étoiles</small></span>
      {badge === current ? <em>Actuel</em> : badge.earned ? <CircleCheck size={19} color="#3fbf87" /> : badge === next ? <span>{count(stars)} / {count(badge.threshold)}</span> : <Lock size={17} />}
    </div>)}</div>
    <p className="gd-note">Toutes les notes comptent : 5 étoiles + 4 étoiles = 9. Elles s’ajoutent 12 heures après la course.</p>
    <div className="rp-box"><Link href="/driver/profile" className="rp-row"><UserRound size={20} /><b className="rp-grow">Mes informations</b><ChevronRight size={18} /></Link></div>
  </main>;
}
