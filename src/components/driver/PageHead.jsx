import { ChevronLeft } from "lucide-react";
import Link from "@/lib/archive-navigation";
import "@/styles/rider-pages.css";
import "@/styles/driver-pages.css";

/** Flèche retour et titre, comme sur toutes les pages du Menu. */
export default function PageHead({ title, onBack, href = "/driver/menu", children }) {
  return <div className="rp-head"><div className="rp-lead">
    {onBack ? <button type="button" className="rp-round" aria-label="Retour" onClick={onBack}><ChevronLeft size={20} /></button> : <Link href={href} className="rp-round" aria-label="Retour"><ChevronLeft size={20} /></Link>}
    <h1>{title}</h1>
  </div>{children}</div>;
}
