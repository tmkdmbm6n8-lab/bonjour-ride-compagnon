import { describe, it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
const enabled = process.env["RUN_CANCELLATION_DATABASE_TESTS"] === "1";
describe.skipIf(!enabled)("Lovable Cloud réel — contrôles sans écriture", () => {
  it("tous les nouveaux dispositifs et autorisation live sont désactivés", async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin
      .from("cancellation_settings")
      .select("*")
      .eq("id", 1)
      .single();
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({
      finance_enabled: false,
      approach_enabled: false,
      compensation_enabled: false,
      commission_monitor_enabled: false,
      cash_monitor_enabled: false,
      live_authorized: false,
      debt_enabled: false,
    });
  });
  it("compte inexistant a zéro courses et aucun ratio invalide", async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.rpc("fraud_driver_summary", {
      _driver: "00000000-0000-4000-8000-000000000000",
    });
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ total: 0, cashArrived: 0, cashCancelled: 0 });
  });
  it.each([
    "driver_fraud_cases",
    "driver_ride_facts",
    "rider_compensations",
    "cancellation_operations",
    "driver_fraud_decisions",
    "ride_approach_samples",
    "rider_debts",
    "rider_debt_events",
    "device_restrictions",
    "rider_devices",
  ])("sans connexion, %s ne révèle aucune donnée", async (table) => {
    const url = process.env["VITE_SUPABASE_URL"];
    const key = process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) throw new Error("Configuration publique absente");
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const headers = new Headers(init?.headers);
          if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`)
            headers.delete("Authorization");
          headers.set("apikey", key);
          return fetch(input, { ...init, headers });
        },
      },
    });
    const result = await client.from(table).select("*").limit(1);
    if (result.error) expect(result.error.code).toBe("42501");
    else expect(result.data).toEqual([]);
  });
  it("un remboursement sur une dette inexistante est refusé sans écriture", async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.rpc("apply_rider_debt_payment", {
      _debt: "00000000-0000-4000-8000-000000000000",
      _rider: "00000000-0000-4000-8000-000000000000",
      _provider: "test:none",
      _amount_cents: 100,
    });
    expect(result.error?.message).toMatch(/introuvable/);
  });
  it("une action administrative sans rôle admin est refusée", async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.rpc("admin_rider_debt_action", {
      _admin: "00000000-0000-4000-8000-000000000000",
      _debt: "00000000-0000-4000-8000-000000000000",
      _action: "write_off",
      _reason: "test sans effet",
      _amount_cents: 0,
    });
    expect(result.error?.message).toMatch(/administrateur/);
  });
});
