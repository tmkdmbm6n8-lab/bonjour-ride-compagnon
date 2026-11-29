import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/archive-fetch";
import { sanitizeSecuritySettings } from "@/lib/security-config";

const defaults = sanitizeSecuritySettings().physicalSafety;

export default function useSosSettings(open) {
  const [settings, setSettings] = useState(defaults);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    apiFetch("/api/security/sos", { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json();
        if (!controller.signal.aborted) setSettings(data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open]);
  return settings;
}
