import useDriverData from "@/hooks/useDriverData";
import PageHead from "./PageHead";

const RING = 2 * Math.PI * 80;

/** Mes notes : la note en très grand, puis les avis ; un anneau tant qu’il manque des notes. */
export default function DriverRatings({ onBack }) {
  const { data, error, reload } = useDriverData("/api/drivers/me/ratings");
  const five = data?.distribution?.find((row) => row.stars === 5)?.count || 0;
  const threshold = data?.threshold || 50, missing = Math.max(1, threshold - (data?.count || 0));
  return <main className="rp drv-rp"><PageHead title="Mes notes" onBack={onBack} />
    {!data ? error ? <><p role="alert" className="rp-bad">{error}</p><button type="button" className="rp-btn" onClick={reload}>Réessayer</button></> : <p className="rp-note">Chargement…</p>
      : data.locked ? <div className="nt-wait">
        <div><svg viewBox="0 0 180 180" aria-hidden="true"><circle cx="90" cy="90" r="80" /><circle className="on" cx="90" cy="90" r="80" strokeDasharray={`${RING * Math.min(1, data.count / threshold)} ${RING}`} opacity={data.count ? 1 : 0} /></svg><p><b>{data.count}</b><small>sur {threshold}</small></p></div>
        <h2>Encore {missing} note{missing > 1 ? "s" : ""}</h2><p>Le détail de vos notes et les avis s’ouvrent à partir de {threshold} notes.</p>
      </div> : <>
        <div className="nt-big"><b>{data.average == null ? "—" : data.average.toFixed(2).replace(".", ",")}</b><span aria-hidden="true">★★★★★</span><small>{data.count} note{data.count > 1 ? "s" : ""}, dont {five} à 5 étoiles</small></div>
        {data.comments.map((comment, index) => <article className="rp-box nt-one" key={index}><span aria-label={`${comment.stars} étoiles`}>{"★".repeat(comment.stars)}</span><p>{comment.text}</p></article>)}
        {!data.comments.length && <p className="gd-note">Aucun avis écrit pour le moment.</p>}
        <p className="gd-note">Avis anonymes, affichés après 12 heures</p>
      </>}
  </main>;
}
