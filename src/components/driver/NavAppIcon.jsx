import { Compass, MapPinned, Route } from "lucide-react";

const DRAWN = { google: MapPinned, waze: Route, apple: Compass };
/** Icônes officielles fournies par chaque marque : { google: "/nav-apps/google.png", … }. En attendant, un dessin neutre. */
const OFFICIAL = {};

export default function NavAppIcon({ app, size = 44 }) {
  const box = { width: size, height: size, borderRadius: size * 0.25, flex: "none", display: "grid", placeItems: "center" };
  if (OFFICIAL[app]) return <img src={OFFICIAL[app]} alt="" style={{ ...box, objectFit: "cover" }} />;
  const Icon = DRAWN[app] || MapPinned;
  return <span aria-hidden="true" style={{ ...box, background: "#e9eaee", color: "#000" }}><Icon size={Math.round(size * 0.56)} /></span>;
}
