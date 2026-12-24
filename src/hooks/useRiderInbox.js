import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/archive-fetch";
import { useSession } from "@/lib/archive-auth";

// Conversations du client avec l’assistance : une seule lecture partagée par l’onglet et sa pastille.
let state = { user: "", rows: null, read: {}, error: "" };
const listeners = new Set();
const put = (next) => { state = { ...state, ...next }; listeners.forEach((listener) => listener()); };
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const key = () => `strasdrive:rider-inbox-read:${state.user}`;
const answered = (row) => row.messages?.at(-1)?.from === "admin";
function keepRead(read) { put({ read }); try { localStorage.setItem(key(), JSON.stringify(read)); } catch { /* stockage indisponible */ } }

export const isUnread = (row, read) => answered(row) && row.status !== "resolved" && read[row.id] !== row.updatedAt;
export const putRow = (row) => put({ rows: [row, ...(state.rows || []).filter((item) => item.id !== row.id)] });
export const dropRow = (id) => put({ rows: (state.rows || []).filter((item) => item.id !== id) });
export const markRead = (row) => { if (row && state.read[row.id] !== row.updatedAt) keepRead({ ...state.read, [row.id]: row.updatedAt }); };

async function load(user) {
  if (!user) return;
  try {
    const res = await apiFetch("/api/users/me/support?page=0"), data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (user !== state.user) return;
    const rows = data.requests || [];
    let stored = null;
    try { stored = localStorage.getItem(key()); } catch { /* stockage indisponible */ }
    // Première ouverture sur cet appareil : les anciennes réponses ne sont pas annoncées comme nouvelles.
    if (stored === null) keepRead(Object.fromEntries(rows.map((row) => [row.id, row.updatedAt])));
    put({ rows, error: "" });
  } catch (error) { if (user === state.user) put({ rows: state.rows || [], error: error.message || "Vos messages ne se chargent pas." }); }
}

/** `every` : délai entre deux lectures, 0 pour ne pas relire. */
export default function useRiderInbox(every = 0) {
  const { data: session } = useSession();
  const user = session?.user?.id || "";
  const snapshot = useSyncExternalStore(subscribe, () => state, () => state);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!user) return;
    if (state.user !== user) {
      put({ user, rows: null, read: {}, error: "" });
      try { put({ read: JSON.parse(localStorage.getItem(key()) || "{}") || {} }); } catch { /* lecture impossible : rien de lu */ }
    }
    setReady(true);
  }, [user]);
  const reload = useCallback(() => load(user), [user]);
  useEffect(() => {
    if (!ready || !every) return undefined;
    void reload();
    const timer = setInterval(() => { if (!document.hidden) void reload(); }, every);
    return () => clearInterval(timer);
  }, [ready, every, reload]);
  return { ...snapshot, reload, unread: (snapshot.rows || []).filter((row) => isUnread(row, snapshot.read)).length };
}
