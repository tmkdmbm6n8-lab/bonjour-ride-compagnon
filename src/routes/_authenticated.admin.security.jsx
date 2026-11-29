import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import AdminLayout from "@/components/AdminLayout";
import AdminRideRecord from "@/components/admin/AdminRideRecord";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/archive-fetch";
import { SECURITY_CONTROLS } from "@/lib/security-config";

export const Route = createFileRoute("/_authenticated/admin/security")({
  component: AdminSecurity,
});

function AdminSecurity() {
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const [rideId, setRideId] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    apiFetch("/api/admin/security-settings", { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        if (!controller.signal.aborted) setSettings(data.settings);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, []);

  async function update(section, option, value) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch("/api/admin/security-settings", {
        method: "PUT",
        body: JSON.stringify({ section, option, value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setSettings(data.settings);
    } catch (err) {
      setError(err.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <AdminLayout>
      <div className="admin-page">
        <h1>Sécurité &amp; Fraude</h1>
        {error && <p role="alert">{error}</p>}
        {!settings && !error && <p role="status">Chargement…</p>}
        {busy && <p role="status">Enregistrement…</p>}
        {settings &&
          Object.entries(SECURITY_CONTROLS).map(([section, { label, options }]) => (
            <fieldset key={section} className="card mb-4" disabled={busy}>
              <legend>{label}</legend>
              {Object.entries({ enabled: "Activer cette protection", ...options }).map(
                ([option, text]) => (
                  <label key={option} className="flex items-center justify-between gap-4 py-2">
                    {text}
                    <Switch
                      aria-label={text}
                      checked={settings[section][option]}
                      onCheckedChange={(value) => update(section, option, value)}
                    />
                  </label>
                ),
              )}
            </fieldset>
          ))}
        <section className="card">
          <h2>Dossier de contestation bancaire</h2>
          <form
            className="flex flex-wrap gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              setRideId(reference.trim().toLowerCase());
            }}
          >
            <input
              className="input"
              aria-label="Identifiant de la course"
              required
              pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
            <button className="btn btn-primary" type="submit">
              Ouvrir le dossier
            </button>
          </form>
          {rideId && <AdminRideRecord key={rideId} id={rideId} onClose={() => setRideId("")} />}
        </section>
      </div>
    </AdminLayout>
  );
}
