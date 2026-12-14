// Copie de secours de la session dans le Keychain de l'iPhone : si iOS vide la mémoire de l'app,
// le chauffeur reste connecté. Sans effet dans un navigateur.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";

const Store = registerPlugin("StrasDriveSecureStore");
const ITEM = "supabase-session";

function available() {
  try {
    return Boolean(Capacitor.isNativePlatform?.() && Capacitor.isPluginAvailable?.("StrasDriveSecureStore"));
  } catch {
    return false;
  }
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
}

let restoring = null;

/** Sans session en mémoire, rétablit celle du Keychain. Ne fait rien si une session existe déjà. */
export function restoreSessionFromKeychain() {
  if (!available()) return Promise.resolve(false);
  if (restoring) return restoring;
  restoring = (async () => {
    try {
      const current = await withTimeout(supabase.auth.getSession(), 1500);
      if (current?.data?.session) return false;
      const stored = await withTimeout(Store.get({ key: ITEM }), 1500);
      if (!stored?.value) return false;
      const saved = JSON.parse(stored.value);
      if (!saved?.access_token || !saved?.refresh_token) return false;
      const { error } = await supabase.auth.setSession({
        access_token: saved.access_token,
        refresh_token: saved.refresh_token,
      });
      return !error;
    } catch {
      return false;
    }
  })();
  return restoring;
}

/** Tient la copie du Keychain à jour (connexion, renouvellement) et la supprime à la déconnexion. */
export function startSessionKeychain() {
  if (!available()) return () => {};
  const save = async (session) => {
    try {
      if (!session?.access_token || !session?.refresh_token) return;
      await Store.set({
        key: ITEM,
        value: JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token }),
      });
    } catch { /* le Keychain est une copie de secours : on ignore l'échec */ }
  };
  supabase.auth.getSession().then(({ data }) => save(data?.session)).catch(() => {});
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") Store.remove({ key: ITEM }).catch(() => {});
    else if (session) void save(session);
  });
  return () => subscription.unsubscribe();
}
