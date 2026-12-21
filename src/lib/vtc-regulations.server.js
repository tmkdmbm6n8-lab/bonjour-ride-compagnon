import { createHash } from "node:crypto";
import { pushUsers } from "./vtc-push.server";
import { sendMail } from "./mail.server";

/** Pages officielles suivies : réglementation VTC, puis règles des boutiques d’applications. */
export const SOURCES = [
  { id: "service-public-vtc", kind: "VTC", title: "Service-Public — Chauffeur de VTC", url: "https://entreprendre.service-public.gouv.fr/vosdroits/F31027?lang=fr" },
  { id: "ecologie-t3p", kind: "VTC", title: "Ministère des Transports — Taxi, VTC : réglementation", url: "https://www.ecologie.gouv.fr/politiques-publiques/taxi-vtc-vmdtr-cpa-reglementation-transports-publics-particuliers-personnes" },
  { id: "bpifrance-vtc", kind: "VTC", title: "Bpifrance — VTC : réglementation et véhicules", url: "https://bpifrance-creation.fr/cid96776/voiture-de-transport-avec-chauffeur-vtc.html?pid=316" },
  { id: "apple-review", kind: "Application", title: "Apple — Règles de l’App Store", url: "https://developer.apple.com/app-store/review/guidelines/" },
  { id: "google-policy", kind: "Application", title: "Google Play — Règles pour les développeurs", url: "https://play.google/developer-content-policy/" },
];
const TABLE = "vtc_regulation_checks";

/** Phrases visibles d’une page, sans menus ni scripts, pour ne comparer que le vrai contenu. */
export function sentencesOf(html) {
  const main = /<main[\s\S]*<\/main>/i.exec(html)?.[0] || html;
  const text = main
    .replace(/<(script|style|noscript|svg|nav|header|footer|form)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|li|h[1-6]|div|td|tr|section|summary|dt|dd)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "’").replace(/&quot;/g, '"');
  const lines = text.split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length >= 40 && !/^(vérifié|mis à jour|publié|modifié|dernière mise)/i.test(l));
  return [...new Set(lines)].slice(0, 1500);
}

export function compareSentences(before, after) {
  const old = new Set(before), fresh = new Set(after);
  return { added: after.filter((l) => !old.has(l)), removed: before.filter((l) => !fresh.has(l)) };
}

const short = (lines) => lines.slice(0, 12).map((l) => l.slice(0, 400));

async function checkSource(admin, source, previous) {
  const now = new Date().toISOString();
  const row = { id: source.id, checked_at: now, ok: false };
  let changed = false;
  try {
    const response = await fetch(source.url, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "StrasDrive/1.0 (veille reglementaire; +https://strasdrive.fr)", Accept: "text/html" } });
    if (!response.ok) throw new Error(`réponse ${response.status}`);
    const sentences = sentencesOf(await response.text());
    // Page vide ou remplacée par un contrôle anti-robot : ne pas la prendre pour un nouveau règlement.
    if (sentences.length < 5) throw new Error("contenu illisible");
    const hash = createHash("sha256").update(sentences.join("\n")).digest("hex");
    Object.assign(row, { ok: true, error: null, hash, sentences });
    if (previous?.hash && previous.hash !== hash) {
      const diff = compareSentences(previous.sentences || [], sentences);
      changed = diff.added.length + diff.removed.length > 0;
      if (changed) Object.assign(row, { changed_at: now, reviewed_at: null, added: short(diff.added), removed: short(diff.removed) });
    }
  } catch (error) {
    row.error = String(error?.message || error).slice(0, 200);
  }
  const { error } = await admin.from(TABLE).upsert(row, { onConflict: "id" });
  if (error) throw new Error("Table de veille réglementaire absente : appliquez le message Lovable.");
  return { ...source, ok: row.ok, changed };
}

/** Vérifie toutes les sources et prévient les administrateurs d’un changement, ou d’une page devenue illisible. */
export async function checkRegulations(admin) {
  const { data, error } = await admin.from(TABLE).select("id,hash,sentences");
  if (error) throw new Error("Table de veille réglementaire absente : appliquez le message Lovable.");
  const known = new Map(data.map((r) => [r.id, r]));
  const results = await Promise.all(SOURCES.map((s) => checkSource(admin, s, known.get(s.id))));
  const changed = results.filter((r) => r.changed), failed = results.filter((r) => !r.ok);
  if (changed.length || failed.length) {
    const roles = await admin.from("user_roles").select("user_id").eq("role", "admin");
    if (roles.error) throw new Error("Administrateurs introuvables");
    const ids = [...new Set(roles.data.map((r) => r.user_id))];
    const title = changed.length ? "Réglementation VTC : changement détecté" : "Veille réglementaire incomplète";
    const lines = [...changed.map((r) => `Modifié : ${r.title}\n${r.url}`), ...failed.map((r) => `À vérifier à la main (page illisible) : ${r.title}\n${r.url}`)];
    await pushUsers(admin, ids, {
      notification: { title, body: (changed.length ? changed : failed).map((r) => r.title).join(", ").slice(0, 180) },
      data: { type: "vtc_regulation", path: "/admin/regulations" },
    }).catch((e) => console.error("Veille, notification :", e?.message || e));
    const users = await Promise.all(ids.map((id) => admin.auth.admin.getUserById(id)));
    const to = [...new Set(users.map((u) => u.data?.user?.email).filter(Boolean))];
    await sendMail({
      to, subject: `StrasDrive — ${title}`,
      text: `${lines.join("\n\n")}\n\nDétail : https://strasdrive.fr/admin/regulations`,
      key: `vtc-regulation-${createHash("sha256").update(lines.join() + new Date().toISOString().slice(0, 10)).digest("hex").slice(0, 40)}`,
    }).catch((e) => console.error("Veille, e-mail :", e?.message || e));
  }
  return { checked: results.length, changed: changed.length, failed: failed.length };
}

export async function listRegulations(admin) {
  const { data, error } = await admin.from(TABLE).select("id,checked_at,changed_at,reviewed_at,ok,error,added,removed");
  const rows = new Map((data || []).map((r) => [r.id, r]));
  return { ready: !error, sources: SOURCES.map((s) => ({ ...s, ...rows.get(s.id) })) };
}

export async function reviewRegulation(admin, id) {
  if (!SOURCES.some((s) => s.id === id)) throw new Error("Source inconnue");
  const { error } = await admin.from(TABLE).update({ reviewed_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error("Enregistrement impossible");
  return listRegulations(admin);
}
