import { useId } from "react";

// Une étoile de plus à chaque niveau, en blanc, légèrement lumineux.
const at = (angle, r) => [60 + r * Math.cos(((angle - 90) * Math.PI) / 180), 60 + r * Math.sin(((angle - 90) * Math.PI) / 180)];
const PLACES = [[[60, 60]], [[40, 60], [80, 60]], [[60, 42], [41, 75], [79, 75]], [[60, 34], [86, 60], [60, 86], [34, 60]],
  [0, 1, 2, 3, 4].map((i) => at(72 * i, 29)), [0, 1, 2, 3, 4, 5].map((i) => at(60 * i, 30)), [[60, 60], ...[0, 1, 2, 3, 4, 5].map((i) => at(60 * i, 33))]];
const SIZES = [25, 17, 15, 13, 12, 11, 11];
const TIERS = [50, 100, 500, 1000, 5000, 10000, 50000];
const star = (x, y, r) => Array.from({ length: 10 }, (_, i) => { const [px, py] = at(36 * i, i % 2 ? r * 0.42 : r); return `${(px - 60 + x).toFixed(2)},${(py - 59 + y).toFixed(2)}`; }).join(" ");

export default function DriverBadge({ badge, size }) {
  const glow = `glow-${useId().replace(/:/g, "")}`;
  const level = Math.max(0, TIERS.indexOf(badge.threshold));
  const stars = PLACES[level].map(([x, y], i) => <polygon key={i} points={star(x, y, SIZES[level])} fill="#fff" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />);
  return <svg viewBox="0 0 120 120" width={size} height={size} style={{ display: "block", overflow: "visible", opacity: badge.earned === false ? 0.22 : 1 }} role="img" aria-label={`${badge.name}${badge.earned === false ? ", à obtenir" : ""}`}>
    {badge.earned !== false && <><defs><filter id={glow} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" /></filter></defs><g filter={`url(#${glow})`} opacity=".42">{stars}</g></>}
    {stars}
  </svg>;
}
