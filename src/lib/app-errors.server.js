import { createHash } from "node:crypto";
import { stableId } from "./scheduled-rides.server";

// Erreurs et crashs des apps, du site et du serveur. Une ligne par problème et par jour, avec un compteur : mille
// téléphones touchés par la même panne n'ajoutent qu'une seule ligne. La journée va de 3 h 30 à 3 h 30 (heure de Paris).
export const APP_ERRORS_TOPIC = "app_errors";
const EMAIL = "internal-app-errors@strasdrive.invalid";
const MAX_ENTRIES = 40, MAX_PROBLEMS_PER_DAY = 400, KEEP_DAYS = 14;
const LEVELS = ["error", "crash"];
const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
export const errorDay = (now = Date.now()) => parisDate.format(new Date(now - 3.5 * 3600000));
const short = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** Retire ce qui pourrait désigner une personne : e-mail, téléphone, jeton, position, paramètres d'adresse web. */
export function cleanText(value, max = 1500) {
  return String(value ?? "").slice(0, 6000)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[e-mail]")
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, "[jeton]")
    .replace(/\b(?:sk|pk|rk|whsec|sb|seti|pi)_[\w]{8,}/g, "[clé]")
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, "$1")
    .replace(/(?:\+33|\b0)[ .-]?[1-9](?:[ .-]?\d{2}){4}\b/g, "[téléphone]")
    .replace(/-?\b\d{1,3}\.\d{4,}\b/g, "[position]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, "[id]")
    .slice(0, max);
}
const keyOf = (item) => short([item.kind, item.source, item.origin.replace(/\d+/g, "#"), item.message.split("\n").slice(0, 4).join("\n").replace(/0x[0-9a-f]+|\d+/gi, "#")].join("|"));
const label = (value, max) => cleanText(value, max).replace(/[^\p{L}\p{N} .,()/_:#[\]-]/gu, "").trim();
const bump = (counts, key, by = 1) => { if (key && (counts[key] || Object.keys(counts).length < 20)) counts[key] = (counts[key] || 0) + by; };

/** Lignes envoyées par un appareil, regroupées par problème. Les anciennes apps envoient aussi des lignes « info » : ignorées. */
export function groupEntries(body, role) {
  const source = ["iphone", "android", "site"].includes(body?.source) ? body.source : /^(iPhone|iPad|arm64|x86)/.test(body?.device || "") ? "iphone" : "android";
  const groups = new Map();
  for (const entry of (Array.isArray(body?.entries) ? body.entries : []).filter((e) => e && LEVELS.includes(e.level)).slice(0, MAX_ENTRIES)) {
    const item = { kind: entry.level, source, message: cleanText(entry.message), origin: label(entry.origin, 160) };
    if (!item.message.trim()) continue;
    const key = keyOf(item), count = Math.min(1000, Math.max(1, Math.floor(Number(entry.count)) || 1));
    const at = Number.isFinite(Date.parse(entry.at)) ? new Date(Math.min(Date.parse(entry.at), Date.now())).toISOString() : new Date().toISOString();
    const known = groups.get(key);
    if (known) { known.count += count; if (at < known.first) known.first = at; if (at > known.last) known.last = at; }
    else groups.set(key, { ...item, key, count, first: at, last: at, role, version: label(body.app, 30), system: label(`${body.device || ""} ${body.os || ""}`, 60) });
  }
  return [...groups.values()];
}

function merge(old, item, person) {
  const next = old || { v: 1, kind: item.kind, source: item.source, message: item.message, origin: item.origin, count: 0, people: [], first: item.first, last: item.last, roles: {}, versions: {}, systems: {} };
  next.count += item.count;
  if (person && !next.people.includes(person) && next.people.length < 200) next.people.push(person);
  if (item.first < next.first) next.first = item.first;
  if (item.last > next.last) next.last = item.last;
  bump(next.roles, item.role, item.count); bump(next.versions, item.version, item.count); bump(next.systems, item.system, item.count);
  return next;
}

let cleanedDay = "", problems = { day: "", at: 0, count: 0 };
async function save(admin, day, item, person) {
  const id = stableId("app-error", `${day}:${item.key}`), table = () => admin.from("contact_messages");
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: row, error } = await table().select("message").eq("id", id).maybeSingle();
    if (error) throw new Error("Journal indisponible");
    if (!row) {
      if (problems.day !== day || Date.now() - problems.at > 60000) {
        const total = await table().select("id", { count: "exact", head: true }).eq("topic", APP_ERRORS_TOPIC).eq("name", day);
        problems = { day, at: Date.now(), count: total.count || 0 };
      }
      if (problems.count >= MAX_PROBLEMS_PER_DAY) return;
      const now = new Date().toISOString();
      const added = await table().insert({ id, name: day, email: EMAIL, topic: APP_ERRORS_TOPIC, status: "resolved", resolved_at: now, message: JSON.stringify(merge(null, item, person)) });
      if (!added.error) { problems.count++; return; }
      if (added.error.code !== "23505") throw new Error("Journal indisponible");
      continue;
    }
    const updated = await table().update({ message: JSON.stringify(merge(JSON.parse(row.message), item, person)) }).eq("id", id).eq("message", row.message).select("id");
    if (updated.error) throw new Error("Journal indisponible");
    if (updated.data.length) return;
  }
}

export async function recordAppErrors(admin, { uid, role, body }) {
  const items = groupEntries(body, role);
  if (!items.length) return { ok: true, saved: 0 };
  const day = errorDay();
  // Empreinte valable un seul jour : elle compte les personnes touchées sans dire qui.
  const person = short(`${process.env["SUPABASE_SERVICE_ROLE_KEY"] || ""}:${day}:${uid}`);
  for (const item of items) await save(admin, day, item, person);
  if (cleanedDay !== day) {
    cleanedDay = day;
    await admin.from("contact_messages").delete().eq("topic", APP_ERRORS_TOPIC).lt("created_at", new Date(Date.now() - KEEP_DAYS * 86400000).toISOString());
  }
  return { ok: true, saved: items.length };
}

// Panne du serveur, et non un refus normal comme « Course déjà prise ».
export const unexpected = (error) => ["TypeError", "ReferenceError", "RangeError", "SyntaxError"].includes(error?.name)
  || /violates|duplicate key|does not exist|schema cache|permission denied for|invalid input syntax|statement timeout|deadlock|fetch failed|Cannot read|undefined|is not a function|Too many subrequests/i.test(String(error?.message || ""));

const waiting = new Map();
async function record(message, origin, role = "") {
  const at = new Date().toISOString();
  const item = { kind: "error", source: "serveur", message, origin: label(origin, 160), role, version: "", system: "", count: 1, first: at, last: at };
  item.key = keyOf(item);
  const state = waiting.get(item.key) || { at: 0, count: 0 };
  state.count++;
  if (waiting.size > 200) waiting.clear();
  waiting.set(item.key, state);
  if (Date.now() - state.at < 60000) return;
  item.count = state.count; state.count = 0; state.at = Date.now();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await save(supabaseAdmin, errorDay(), item, "");
}

/** Anomalie repérée par le serveur sans qu'il tombe en panne (position GPS refusée). */
export async function recordAnomaly(message, origin, role = "") {
  try { await record(cleanText(message), origin, role); } catch (reason) { console.error("Journal des erreurs :", reason?.message || reason); }
}

/** Au plus une écriture par minute et par problème ; entre-temps, on compte seulement. */
export async function recordServerError(error, input) {
  try {
    if (!unexpected(error) || /\/app-logs/.test(input?.path || "")) return;
    const path = String(input?.path || "").split("?")[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id");
    const message = cleanText(`${error.name}: ${error.message}\n${String(error.stack || "").split("\n").slice(1, 6).join("\n")}`);
    await record(message, `${input?.method || "GET"} ${path}`);
  } catch (reason) { console.error("Journal des erreurs :", reason?.message || reason); }
}
