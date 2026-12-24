import { Compass, MapPinned, Route } from "lucide-react";

const DRAWN = { google: MapPinned, waze: Route, apple: Compass };
/** Logos fournis, posés sur le gris de l’app (mêmes images dans les apps iPhone et Android). */
const OFFICIAL = { google: "/nav-apps/google.png", waze: "/nav-apps/waze.png", apple: "/nav-apps/apple.png" };

export default function NavAppIcon({ app, size = 44 }) {
  const box = { width: size, height: size, borderRadius: size * 0.25, flex: "none", display: "grid", placeItems: "center" };
  if (OFFICIAL[app]) return <img src={OFFICIAL[app]} alt="" style={{ ...box, objectFit: "cover", boxShadow: "inset 0 0 0 1px #3a3a40" }} />;
  const Icon = DRAWN[app] || MapPinned;
  return <span aria-hidden="true" style={{ ...box, background: "#e9eaee", color: "#000" }}><Icon size={Math.round(size * 0.56)} /></span>;
}
