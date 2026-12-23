import { ChevronRight } from "lucide-react";
import Link from "@/lib/archive-navigation";

/** Une option par ligne : icône, titre, explication (menus chauffeur et client). */
export default function MenuCard({ icon: Icon, title, text, href, onClick, highlighted, count = 0 }) {
  const body = <><span className="drv-menu-icon"><Icon size={20} aria-hidden="true" /></span><span><strong>{title}</strong><small>{text}</small></span>{count > 0 && <i className="drv-menu-count" style={{ fontStyle: "normal" }}>{count}</i>}<ChevronRight size={18} aria-hidden="true" /></>;
  const className = `drv-menu-card${highlighted ? " highlighted" : ""}`;
  return href ? <Link href={href} className={className}>{body}</Link> : <button type="button" className={className} onClick={onClick}>{body}</button>;
}
