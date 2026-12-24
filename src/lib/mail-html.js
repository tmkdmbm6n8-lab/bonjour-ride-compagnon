/** Mise en page commune de tous les e-mails StrasDrive : bandeau gris, logo, titre, texte, infos, un bouton. */
const SITE = "https://strasdrive.fr";
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const lines = (value) => esc(String(value ?? "").trim()).replace(/\r?\n/g, "<br>");
/** Seulement des liens https : un texte saisi par une personne ne devient jamais un lien. */
const link = (url) => { const full = String(url || "").startsWith("/") ? SITE + url : String(url || ""); return full.startsWith("https://") ? esc(full) : ""; };

const row = ([label, value, url]) => `<tr><td style="padding:12px 12px 12px 0;border-top:1px solid #e6e7ea;font-size:15px;line-height:1.4;color:#777a82;vertical-align:top">${esc(label)}</td><td align="right" style="padding:12px 0;border-top:1px solid #e6e7ea;font-size:15px;line-height:1.4;font-weight:600;color:#111113;vertical-align:top;word-break:break-word">${link(url) ? `<a href="${link(url)}" style="color:#111113">${esc(value)}</a>` : esc(value)}</td></tr>`;
const block = ({ label, text, url }) => `${label ? `<div style="margin:18px 0 6px;font-size:13px;line-height:1.4;color:#777a82">${esc(label)}</div>` : ""}<div style="margin:${label ? 0 : 18}px 0 0;padding:14px 16px;background:#f1f2f4;border-radius:14px;font-size:15px;line-height:1.5;color:#2b2d33;word-break:break-word">${link(url) ? `<a href="${link(url)}" style="color:#2b2d33">${lines(text)}</a>` : lines(text)}</div>`;

/**
 * @param {{ title: string, intro?: string, code?: string, codeNote?: string, rows?: any[], blocks?: any[], button?: { label: string, url: string }, note?: string }} view
 */
export function mailHtml({ title, intro, code, codeNote, rows = [], blocks = [], button, note }) {
  const shown = rows.filter((r) => r && r[1]), boxes = blocks.filter((b) => b && b.text);
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f1f2f4;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(code ? `${code} · ${intro || ""}` : intro || title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f2f4"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:520px;background:#ffffff;border-radius:24px;border-collapse:separate;overflow:hidden;${FONT}">
<tr><td bgcolor="#2c2d32" style="padding:26px 28px;background:#2c2d32;border-radius:24px 24px 0 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td><img src="${SITE}/mail-logo.png" width="58" height="58" alt="" style="display:block;border:0;border-radius:17px"></td><td style="padding-left:15px;font-size:22px;font-weight:700;color:#ffffff;${FONT}">StrasDrive</td></tr></table></td></tr>
<tr><td style="padding:30px 28px 0;${FONT}">
<h1 style="margin:0 0 10px;font-size:27px;line-height:1.2;font-weight:700;letter-spacing:-.5px;color:#111113">${esc(title)}</h1>
${intro ? `<p style="margin:0;font-size:16px;line-height:1.5;color:#55585f">${lines(intro)}</p>` : ""}
${code ? `<div style="margin:26px 0 8px;font-size:46px;line-height:1.1;font-weight:700;letter-spacing:1px;color:#111113;white-space:nowrap">${esc(code)}</div>` : ""}
${codeNote ? `<p style="margin:0;font-size:14px;line-height:1.5;color:#777a82">${esc(codeNote)}</p>` : ""}
${shown.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;${FONT}">${shown.map(row).join("")}</table>` : ""}
${boxes.map(block).join("\n")}
${button && link(button.url) ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px"><tr><td bgcolor="#111113" style="background:#111113;border-radius:26px"><a href="${link(button.url)}" style="display:inline-block;padding:15px 25px;font-size:16px;line-height:1.2;font-weight:700;color:#ffffff;text-decoration:none;${FONT}">${esc(button.label)}</a></td></tr></table>` : ""}
${note ? `<div style="margin-top:28px;padding-top:16px;border-top:1px solid #e6e7ea;font-size:14px;line-height:1.5;color:#777a82">${lines(note)}</div>` : ""}
</td></tr>
<tr><td style="padding:34px 28px 28px;font-size:12px;line-height:1.6;color:#8d9098;${FONT}">StrasDrive · Strasbourg<br>Message automatique, merci de ne pas y répondre.</td></tr>
</table></td></tr></table></body></html>`;
}
