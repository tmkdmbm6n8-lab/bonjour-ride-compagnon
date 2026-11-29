import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import AdminLayout from "@/components/AdminLayout";
import AdminRideRecord from "@/components/admin/AdminRideRecord";
import { apiFetch } from "@/lib/archive-fetch";
import { SECURITY_CONTROLS } from "@/lib/security-config";
import { ShieldCheck, ShieldAlert, Navigation, Smartphone, DollarSign, LifeBuoy, FileText, CheckCircle2, XCircle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/security")({
  head: () => ({
    meta: [
      { title: "Sécurité & Contrôle des fraudes · Administration StrasDrive" },
      { name: "description", content: "Gestion des protections anti-fraude, intégrité et paramètres de sécurité." },
      { property: "og:title", content: "Sécurité & Contrôle des fraudes · Administration StrasDrive" },
      { property: "og:description", content: "Gestion des protections anti-fraude, intégrité et paramètres de sécurité." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminSecurity,
});

const SECTION_ICONS = {
  fakeGps: Navigation,
  deviceIntegrity: Smartphone,
  driverInertia: ShieldAlert,
  financialSafety: DollarSign,
  physicalSafety: LifeBuoy,
};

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
        if (!res.ok) throw new Error(data.error || "Erreur de chargement");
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

    // Mise à jour optimiste immédiate dans l'UI
    setSettings((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [section]: {
          ...prev[section],
          [option]: value,
        },
      };
    });

    try {
      const res = await apiFetch("/api/admin/security-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section, option, value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur lors de la sauvegarde");
      setSettings(data.settings);
    } catch (err) {
      setError(err.message);
      // En cas d'échec, recharger l'état réel
      apiFetch("/api/admin/security-settings")
        .then((r) => r.json())
        .then((d) => d.settings && setSettings(d.settings))
        .catch(() => {});
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <AdminLayout>
      <div style={{ maxWidth: 840, margin: "0 auto", padding: "16px 12px 60px" }}>
        
        {/* Entête */}
        <header style={{ marginBottom: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#d8b668", textTransform: "uppercase", letterSpacing: "0.06em" }}>
              StrasDrive · Administration
            </span>
          </div>
          <h1 style={{ fontSize: "clamp(22px, 5vw, 28px)", fontWeight: 700, color: "#f8fafc", margin: "0 0 6px" }}>
            Sécurité &amp; Prévention des fraudes
          </h1>
          <p style={{ color: "#94a3b8", fontSize: 14, margin: 0 }}>
            Activez ou désactivez chaque module et sous-option à volonté selon les besoins de vos tests.
          </p>
        </header>

        {error && (
          <div style={{ background: "#450a0a", border: "1px solid #dc2626", borderRadius: 12, padding: "12px 16px", color: "#fca5a5", fontSize: 14, marginBottom: 20 }}>
            {error}
          </div>
        )}

        {!settings && !error && (
          <div style={{ textAlign: "center", padding: "40px 0", color: "#64748b" }}>
            Chargement des paramètres de sécurité…
          </div>
        )}

        {settings && (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {Object.entries(SECURITY_CONTROLS).map(([section, { label, options }]) => {
              const Icon = SECTION_ICONS[section] || ShieldCheck;
              const isSectionEnabled = settings[section]?.enabled !== false;

              return (
                <div
                  key={section}
                  style={{
                    background: "#12141a",
                    border: isSectionEnabled ? "1px solid #333947" : "1px solid #222630",
                    borderRadius: 16,
                    padding: "16px 18px",
                    transition: "all 0.2s ease",
                  }}
                >
                  {/* Ligne principale de la section */}
                  <div
                    onClick={() => update(section, "enabled", !isSectionEnabled)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 14,
                      cursor: "pointer",
                      paddingBottom: Object.keys(options).length > 0 ? 14 : 0,
                      borderBottom: Object.keys(options).length > 0 ? "1px solid #1e232e" : "none",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 10,
                          background: isSectionEnabled ? "#2a2416" : "#1a1d24",
                          color: isSectionEnabled ? "#d8b668" : "#64748b",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        <Icon size={20} />
                      </div>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 16, fontWeight: 600, color: isSectionEnabled ? "#f8fafc" : "#94a3b8" }}>
                            {label}
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: "2px 7px",
                              borderRadius: 999,
                              background: isSectionEnabled ? "#2a2416" : "#1e232d",
                              color: isSectionEnabled ? "#d8b668" : "#64748b",
                              border: isSectionEnabled ? "1px solid #6a5323" : "1px solid #333a48",
                            }}
                          >
                            {isSectionEnabled ? "ACTIF" : "DÉSACTIVÉ"}
                          </span>
                        </div>
                        <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>
                          {isSectionEnabled ? "Module de protection actif" : "Protection suspendue pour les tests"}
                        </p>
                      </div>
                    </div>

                    {/* Switch principal doré */}
                    <div
                      className={`drv-switch ${isSectionEnabled ? "on" : ""}`}
                      style={{
                        flexShrink: 0,
                        background: isSectionEnabled ? "#c9a227" : "#2a2d36",
                        cursor: "pointer",
                      }}
                      role="switch"
                      aria-checked={isSectionEnabled}
                    >
                      <div className="knob" style={{ background: "#ffffff" }} />
                    </div>
                  </div>

                  {/* Sous-options */}
                  {Object.keys(options).length > 0 && (
                    <div
                      style={{
                        paddingTop: 10,
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        opacity: isSectionEnabled ? 1 : 0.4,
                        pointerEvents: isSectionEnabled ? "auto" : "none",
                        transition: "opacity 0.2s ease",
                      }}
                    >
                      {Object.entries(options).map(([option, text]) => {
                        const isChecked = settings[section]?.[option] !== false;
                        return (
                          <div
                            key={option}
                            onClick={() => update(section, option, !isChecked)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 12,
                              padding: "10px 8px",
                              borderRadius: 8,
                              cursor: "pointer",
                              transition: "background 0.15s ease",
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.background = "#181b23")}
                            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                          >
                            <span style={{ fontSize: 13, color: isChecked ? "#e2e8f0" : "#94a3b8", lineHeight: 1.4 }}>
                              {text}
                            </span>

                            {/* Switch secondaire doré plus compact */}
                            <div
                              className={`drv-switch ${isChecked ? "on" : ""}`}
                              style={{
                                width: 42,
                                height: 24,
                                padding: 2,
                                flexShrink: 0,
                                background: isChecked ? "#c9a227" : "#2a2d36",
                              }}
                              role="switch"
                              aria-checked={isChecked}
                            >
                              <div
                                className="knob"
                                style={{
                                  width: 20,
                                  height: 20,
                                  background: "#ffffff",
                                  transform: isChecked ? "translateX(18px)" : "translateX(0)",
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Section Dossier Contestation Bancaire */}
        <section
          style={{
            marginTop: 32,
            background: "#12141a",
            border: "1px solid #333947",
            borderRadius: 16,
            padding: "20px 18px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <FileText size={20} color="#d8b668" />
            <h2 style={{ fontSize: 17, fontWeight: 700, color: "#f8fafc", margin: 0 }}>
              Dossier de contestation bancaire
            </h2>
          </div>
          <p style={{ fontSize: 13, color: "#94a3b8", marginBottom: 16, lineHeight: 1.5 }}>
            Générez le dossier de preuves certifiées (horodatages GPS, trajet réalisé, messages, empreinte terminal) à transmettre à la banque en cas de litige.
          </p>

          <form
            style={{ display: "flex", flexWrap: "wrap", gap: 10 }}
            onSubmit={(event) => {
              event.preventDefault();
              setRideId(reference.trim().toLowerCase());
            }}
          >
            <input
              style={{
                flex: "1 1 260px",
                padding: "10px 14px",
                background: "#0c0d11",
                border: "1px solid #333947",
                borderRadius: 10,
                color: "#f8fafc",
                fontSize: 14,
                outline: "none",
              }}
              placeholder="Identifiant de la course (ex: 832d2011-e405-...)"
              aria-label="Identifiant de la course"
              required
              pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
            <button
              type="submit"
              style={{
                padding: "10px 18px",
                background: "#c9a227",
                color: "#0c0a09",
                border: "none",
                borderRadius: 10,
                fontWeight: 600,
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              Ouvrir le dossier
            </button>
          </form>

          {rideId && (
            <div style={{ marginTop: 20 }}>
              <AdminRideRecord key={rideId} id={rideId} onClose={() => setRideId("")} />
            </div>
          )}
        </section>
      </div>
    </AdminLayout>
  );
}
