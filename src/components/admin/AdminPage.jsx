import { useLayoutEffect, useRef } from "react";
import "@/styles/admin-kit.css";

/**
 * Page d’administration au style de « Charge du site » : sur-titre coloré, grand titre, indicateurs en tête,
 * puis le contenu dans des cartes bleu nuit. Utilisé aussi par l’espace flotte.
 * Chaque onglet a sa couleur (`accent`) : lueur de l’en-tête, sur-titre, contour des cartes et lien actif du menu.
 * @param {{accent?:string, eyebrow:string, icon:any, title:any, subtitle?:any, actions?:any, kpis?:Array<{label:string,value:any,icon:any,tone?:string,hint?:string,onClick?:Function}>, children:any, narrow?:boolean}} props
 */
export default function AdminPage({ accent = "#eab308", eyebrow, icon: Icon, title, subtitle, actions, kpis, children, narrow }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const shell = ref.current?.closest(".adm-shell");
    shell?.style.setProperty("--page-accent", accent);
    return () => shell?.style.removeProperty("--page-accent");
  }, [accent]);
  return (
    <div ref={ref} style={{ "--page-accent": accent }} className={`site-monitor-page adm-page${narrow ? " adm-page-narrow" : ""}`}>
      <header className="site-monitor-header adm-page-head">
        <div>
          <p className="site-monitor-eyebrow">{Icon && <Icon size={15} />} {eyebrow}</p>
          <h1>{title}</h1>
          {subtitle && <p className="site-monitor-subtitle">{subtitle}</p>}
        </div>
        {actions && <div className="site-monitor-controls adm-page-actions">{actions}</div>}
      </header>
      {kpis?.length > 0 && (
        <section className="monitor-kpis adm-page-kpis" aria-label="Indicateurs">
          {kpis.map(({ label, value, icon: KIcon, tone = "cyan", hint, onClick }) => {
            const body = (
              <>
                <span className="monitor-kpi-label">{KIcon && <KIcon size={18} />}{label}</span>
                <strong>{value ?? "—"}</strong>
                {hint && <small>{hint}</small>}
              </>
            );
            return onClick
              ? <button type="button" key={label} onClick={onClick} className={`monitor-card monitor-kpi tone-${tone} adm-kpi-button`}>{body}</button>
              : <article key={label} className={`monitor-card monitor-kpi tone-${tone}`}>{body}</article>;
          })}
        </section>
      )}
      <div className="adm-page-body">{children}</div>
    </div>
  );
}

/** Nombre au format français (espaces fines). */
export const num = (n) => (n == null || Number.isNaN(Number(n)) ? "—" : Number(n).toLocaleString("fr-FR"));
/** Montant en euros. */
export const eur = (n) => Number(n || 0).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
