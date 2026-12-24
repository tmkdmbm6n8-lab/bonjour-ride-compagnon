import { CircleAlert } from "lucide-react";

/** Message d’erreur : carte douce, première phrase en gras, le reste en gris. */
export default function ErrorCard({ text, className = "" }) {
  const words = String(text || "").trim();
  if (!words) return null;
  const cut = words.match(/^([\s\S]*?[.!?]) +(\p{Lu}[\s\S]*)$/u);
  const title = (cut ? cut[1] : words).replace(/\.$/, ""), detail = cut ? cut[2] : "";
  return <div role="alert" className={`error-card ${className}`}><CircleAlert size={22} aria-hidden="true" /><p><b>{title}</b>{detail && <small>{detail}</small>}</p></div>;
}
