import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { forgetAppLogin, pendingAppLogin, rememberAppLogin } from "@/lib/app-login";

const APP = "fr.strasdrive.app://login";
const FAILED = "Connexion impossible. Revenez dans l’app et réessayez.";

/** Page de passage : l’app l’ouvre pour « Continuer avec Google » ou « Continuer avec Apple », puis reprend la main. */
function AppLoginPage() {
  const [link, setLink] = useState(""), [error, setError] = useState("");
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const query = new URLSearchParams(window.location.search);
    async function begin(provider, challenge) {
      const { data } = await supabase.auth.getSession();
      rememberAppLogin({ challenge, before: data.session?.access_token || "" });
      const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: `${window.location.origin}/login`, ...(provider === "google" ? { extraParams: { prompt: "select_account" } } : {}) });
      if (result.redirected) return;
      if (result.error) throw result.error;
      await finish();
    }
    async function finish() {
      const pending = pendingAppLogin();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      // Une ancienne session du navigateur ne compte pas : il faut celle que Google ou Apple vient d’ouvrir.
      if (!pending || !token || token === pending.before) throw new Error(FAILED);
      const res = await fetch("/api/public/native/auth/app-code", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ challenge: pending.challenge }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || FAILED);
      forgetAppLogin();
      const target = `${APP}?code=${encodeURIComponent(body.code)}`;
      setLink(target);
      window.location.href = target;
    }
    const provider = query.get("provider"), challenge = query.get("challenge") || "";
    const run = query.get("done") ? finish() : ["google", "apple"].includes(provider) && /^[A-Za-z0-9_-]{43}$/.test(challenge) ? begin(provider, challenge) : Promise.reject(new Error(FAILED));
    run.catch((e) => { forgetAppLogin(); setError(e?.message || FAILED); });
  }, []);
  return <main style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, padding: 24, background: "#000", color: "#fff", textAlign: "center" }}>
    <h1 style={{ fontSize: 30, color: "#fff" }}>StrasDrive</h1>
    <p role="status">{error || (link ? "Vous êtes connecté." : "Connexion en cours…")}</p>
    {(link || error) && <a href={link || `${APP}?error=1`} style={{ minHeight: 50, padding: "14px 26px", borderRadius: 99, background: "#fff", color: "#000", fontWeight: 700, textDecoration: "none" }}>Revenir dans l’app</a>}
  </main>;
}

export const Route = createFileRoute("/app-login")({
  ssr: false,
  head: () => ({ meta: [{ title: "Connexion · StrasDrive" }, { name: "robots", content: "noindex" }] }),
  component: AppLoginPage,
});
