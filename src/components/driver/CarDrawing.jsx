import { useId } from "react";

// Le dessin prend la couleur de la fiche ; gris foncé tant qu’elle est inconnue.
const COLORS = [[/blanc|white/i, "#e8e9ec", "#b9bcc4"], [/noir|black/i, "#3a3b40", "#17181b"], [/bleu|blue/i, "#6f8fb8", "#3c587d"], [/rouge|bordeaux|red/i, "#c4524e", "#7d2927"], [/vert|green/i, "#5f9179", "#345445"], [/beige|marron|brun|or\b/i, "#b9a68a", "#7c6a50"], [/gris|argent|silver|grey|gray/i, "#a4a8b0", "#6d7078"]];

function Wheel({ x }) {
  return <><circle cx={x} cy="92" r="20" fill="#0b0b0c" /><circle cx={x} cy="92" r="13.5" fill="#8d9097" /><circle cx={x} cy="92" r="10" fill="#2a2b2f" />{[0, 36, 72, 108, 144].map((a) => <rect key={a} x={x - 1.3} y="80" width="2.6" height="24" rx="1.3" fill="#a9acb3" transform={`rotate(${a} ${x} 92)`} />)}</>;
}

export default function CarDrawing({ color = "" }) {
  const id = `car-${useId().replace(/:/g, "")}`;
  const [, top, bottom] = COLORS.find(([test]) => test.test(color)) || [null, "#4a4b51", "#2b2c30"];
  return <svg viewBox="0 0 320 120" width="100%" style={{ display: "block" }} aria-hidden="true">
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={top} /><stop offset="1" stopColor={bottom} /></linearGradient></defs>
    <ellipse cx="160" cy="112" rx="146" ry="5" fill="#000" opacity=".5" />
    <path d="M14 84C12 70 18 62 34 58L84 50C104 32 128 22 164 22C204 22 226 34 246 50L288 57C304 61 309 70 308 84C307 92 302 94 294 94L30 94C20 94 15 92 14 84Z" fill={`url(#${id})`} />
    <path d="M98 50C114 36 134 30 158 30L158 51L96 54Z" fill="#0c0d0f" /><path d="M165 30C194 30 212 37 230 50L165 51Z" fill="#0c0d0f" />
    <path d="M161 54L161 92M97 56C93 68 94 82 99 92M232 54C229 64 226 70 222 74" stroke="#00000030" strokeWidth="1.4" fill="none" />
    <rect x="172" y="60" width="14" height="2.6" rx="1.3" fill="#00000045" /><rect x="108" y="60" width="14" height="2.6" rx="1.3" fill="#00000045" />
    <path d="M16 68L34 63L36 68L16 74Z" fill="#fff" /><path d="M306 68L290 62L288 67L307 73Z" fill="#d8433f" />
    <Wheel x={72} /><Wheel x={250} />
  </svg>;
}
