import { supabase } from "@/integrations/supabase/client";
import { vtcRequest } from "./vtc.functions";

// Erreurs du site (client, chauffeur, admin, flotte) : gardées dans le navigateur, puis envoyées en un seul paquet.
// Le moment est tiré au hasard pour que tous les appareils n'écrivent pas en même temps au serveur.
const KEY = "strasdrive:errors", MAX = 40, GAP_MS = 15 * 60000;
const NOISE = /^Script error\.?$|ResizeObserver loop|chrome-extension:|moz-extension:|safari-web-extension:|AbortError|Failed to fetch dynamically imported|Load failed|NetworkError|Failed to fetch/i;
let timer = null, lastSent = 0, failures = 0, started = false;

const read = () => { try { const list = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(list) ? list : []; } catch { return []; } };
const write = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX))); } catch { /* Stockage plein ou bloqué. */ } };

export function recordClientError(error, level = "error") {
  if (typeof window === "undefined") return;
  const message = `${error?.name || "Error"}: ${error?.message || error}`.slice(0, 500);
  const stack = String(error?.stack || "").split("\n").slice(0, 8).join("\n").slice(0, 900);
  if (NOISE.test(error?.message || String(error)) || NOISE.test(stack)) return;
  const origin = window.location.pathname, list = read();
  const known = list.find((item) => item.origin === origin && item.level === level && item.message.startsWith(message));
  if (known) known.count = Math.min(1000, (known.count || 1) + 1);
  else list.push({ at: new Date().toISOString(), level, origin, message: `${message}\n${stack}`, count: 1 });
  write(list);
  plan();
}

function plan() {
  if (timer || !read().length) return;
  const rest = Math.max(0, lastSent + GAP_MS * 2 ** Math.min(failures, 4) - Date.now());
  timer = setTimeout(() => { timer = null; void send(); }, (lastSent ? rest : 0) + 10000 + Math.random() * 80000);
}

async function send() {
  const list = read();
  if (!list.length) return;
  lastSent = Date.now();
  try {
    const { data: { session } } = await supabase.auth.getSession();
    // Personne n'est connecté : les erreurs attendent la prochaine connexion.
    if (!session) return;
    await vtcRequest({ data: { path: "/api/app-logs", method: "POST", body: { source: "site", device: navigator.userAgent.match(/\(([^;)]+)/)?.[1] || "", os: "", app: "site", entries: list } } });
    failures = 0;
    const sent = new Map(list.map((item) => [item.at + item.message, item.count]));
    write(read().flatMap((item) => { const left = item.count - (sent.get(item.at + item.message) || 0); return left > 0 ? [{ ...item, count: left }] : []; }));
  } catch { failures++; }
  plan();
}

export function startErrorLog() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("error", (event) => { if (event.error || event.message) recordClientError(event.error || new Error(event.message)); });
  window.addEventListener("unhandledrejection", (event) => { if (event.reason) recordClientError(event.reason instanceof Error ? event.reason : new Error(String(event.reason?.message || event.reason))); });
  plan();
}
