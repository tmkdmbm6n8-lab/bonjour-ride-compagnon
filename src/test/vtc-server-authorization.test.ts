// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({
  role: "rider",
  phoneRequired: false,
  ride: null as Record<string, unknown> | null,
  online: false,
  location: null as { lat: number; lng: number } | null,
  writes: [] as unknown[],
  reads: [] as string[],
  messages: [] as unknown[],
  rpc: [] as unknown[],
  filters: [] as { table: string; key: string; value: unknown }[],
}));
function query(table: string, admin = false) {
  const data = () =>
    table === "user_roles"
      ? [{ role: fake.role }]
      : table === "profiles"
        ? { id: "self", name: "Self", balance: 100, phone_verification_required: fake.phoneRequired }
        : table === "drivers"
          ? { user_id: "self", is_online: fake.online, location: fake.location }
          : table === "rides"
            ? fake.ride
            : table === "contact_messages"
              ? fake.messages
              : [];
  let single = false,
    mutation = false;
  const q: Record<string, unknown> = {
    select() {
      return q;
    },
    eq(key: string, value: unknown) {
      fake.filters.push({ table, key, value });
      return q;
    },
    in() {
      return q;
    },
    limit() {
      return q;
    },
    range() {
      return q;
    },
    order() {
      return q;
    },
    single() {
      single = true;
      return q;
    },
    maybeSingle() {
      single = true;
      return q;
    },
    insert(value: unknown) {
      mutation = true;
      fake.writes.push({ table, value });
      if (table === "contact_messages") fake.messages.push(value);
      return q;
    },
    update(value: unknown) {
      mutation = true;
      fake.writes.push({ table, value });
      return q;
    },
    then(resolve: (value: unknown) => unknown) {
      if (!mutation) fake.reads.push(`${admin ? "admin" : "user"}:${table}`);
      const value = data();
      return Promise.resolve({
        data: single ? value : Array.isArray(value) ? value : value ? [value] : [],
        error: null,
      }).then(resolve);
    },
  };
  return q;
}
vi.mock('@/lib/payment-mode.server',()=>({paymentEnvironment:async()=> 'live',withPaymentLease:async(run:()=>Promise<unknown>)=>run()}));
vi.mock('@/lib/support-bot.server',()=>({answerSupport:async()=>null,withBotAnswer:async(_admin:unknown,sent:unknown)=>sent,tellAdminsDirectly:async()=>undefined}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => query(table, true),
    rpc: async (name: string, args: Record<string, unknown>) => {
      fake.rpc.push({ name, args });
      return { data: { active: false, target: null, remaining: 2 }, error: null };
    },
  },
}));
import { handleVtc } from "@/lib/vtc.server";
const context = () => ({
  userId: "self",
  claims: { email: "self@example.test" },
  supabase: { from: (table: string) => query(table) },
});
beforeEach(() => {
  fake.role = "rider";
  fake.phoneRequired = false;
  fake.ride = { id: "private", rider_id: "other", driver_id: "different", status: "accepted" };
  fake.online = false;
  fake.location = null;
  fake.writes = [];
  fake.reads = [];
  fake.messages = [];
  fake.filters = [];
  fake.rpc = [];
});
describe("autorisations réelles du gestionnaire serveur", () => {
  it('bloque une réservation et la flotte avant vérification du nouveau compte',async()=>{
    fake.phoneRequired=true;
    for(const path of ['/api/rides','/api/fleet']) await expect(handleVtc({path,method:'POST',body:{}},context())).rejects.toThrow('Vérifiez votre téléphone');
    expect(fake.writes).toEqual([]);
  });
  it('refuse de remplacer le téléphone sans preuve SMS',async()=>{
    await expect(handleVtc({path:'/api/users/me',method:'PATCH',body:{phone:'0671234567'}},context())).rejects.toThrow('Vérifiez le nouveau numéro');
    expect(fake.writes).toEqual([]);
  });
  it("renvoie à nouveau le profil chauffeur et son compteur d’avertissements", async () => {
    fake.role = "driver";
    const result = await handleVtc({ path: "/api/drivers/me", method: "GET" }, context());
    expect(result.driver).toBeTruthy();
    expect(result.driver.activeWarningsCount).toBe(0);
    expect(fake.writes).toEqual([]);
  });
  it("réserve les retours aux chauffeurs et range les idées et les signalements séparément", async () => {
    const path = "/api/drivers/me/feedback";
    const body = { kind: "idea", message: "  Une idée  ", email: "spoof@example.test", name: "Intrus" };
    await expect(handleVtc({ path, method: "POST", body }, context())).rejects.toThrow(/chauffeur/);
    expect(fake.writes).toEqual([]);
    fake.role = "driver";
    await expect(handleVtc({ path, method: "POST", body: { ...body, kind: "safety" } }, context())).rejects.toThrow(/invalide/);
    await handleVtc({ path, method: "POST", body }, context());
    await handleVtc({ path, method: "POST", body: { kind: "report", message: "Un problème" } }, context());
    expect(fake.messages.map((row:any)=>({...row,message:JSON.parse(row.message).messages[0].text}))).toEqual([
      { name: "Self", email: "self@example.test", topic: "driver_feedback_idea", message: "Une idée" },
      { name: "Self", email: "self@example.test", topic: "driver_feedback_report", message: "Un problème" },
    ]);

    const inbox = { path: "/api/admin/driver-feedback?kind=report", method: "GET" };
    await expect(handleVtc(inbox, context())).rejects.toThrow(/administrateur/);
    fake.role = "admin";
    await handleVtc(inbox, context());
    expect(fake.filters).toContainEqual({ table: "contact_messages", key: "topic", value: "driver_feedback_report" });
  });
  it("lie une activation Destination à la session chauffeur et valide les coordonnées", async () => {
    const request = {
      path: "/api/drivers/me/destination", method: "POST",
      body: { action: "activate", userId: "other", target: { address: " Strasbourg ", lat: 48.58, lng: 7.75 } },
    };
    await expect(handleVtc(request, context())).rejects.toThrow(/chauffeur/);
    expect(fake.rpc).toEqual([]);
    fake.role = "driver";
    await expect(handleVtc({ ...request, body: { ...request.body, target: { lat: 95, lng: 7.75, address: "Invalide" } } }, context()))
      .rejects.toThrow("Destination invalide");
    await handleVtc(request, context());
    expect(fake.rpc).toEqual([{ name: "set_driver_destination", args: {
      p_driver: "self", p_action: "activate", p_target: { address: "Strasbourg", lat: 48.58, lng: 7.75 },
    } }]);
  });
  it("refuse l’arrivée au-delà de 150 mètres, même pour une course test", async () => {
    fake.role = "driver";
    fake.ride = { id: "private", rider_id: "rider", driver_id: "self", status: "accepted", is_test: true, pickup: { lat: 48.58, lng: 7.75 } };
    fake.location = { lat: 48.5820, lng: 7.75 };
    await expect(handleVtc({ path: "/api/rides/private/arrive", method: "POST" }, context())).rejects.toThrow(/Rapprochez-vous/);
    expect(fake.writes.some((write: any) => write.table === 'rides')).toBe(false);
  });
  it.each(["rider", "driver"])("refuse les mesures d’administration au rôle %s", async role => {
    fake.role = role;
    await expect(handleVtc({ path: "/api/admin/monitoring", method: "GET" }, context())).rejects.toThrow("Accès administrateur requis");
    expect(fake.reads).not.toContain("admin:drivers");
  });
  it("refuse un client dans les fonctions administrateur avant toute écriture", async () => {
    await expect(
      handleVtc({ path: "/api/admin/users", method: "DELETE", body: {} }, context()),
    ).rejects.toThrow(/administrateur/);
    expect(fake.writes).toEqual([]);
    expect(fake.reads.some((x) => x.startsWith("admin:"))).toBe(false);
  });
  it("refuse la course d’un autre client", async () => {
    await expect(handleVtc({ path: "/api/rides/private" }, context())).rejects.toThrow(
      /inaccessible/,
    );
    expect(fake.writes).toEqual([]);
  });
  it("refuse une mutation en GET sans lire ni modifier la course", async () => {
    await expect(handleVtc({ path: "/api/rides/private/complete" }, context())).rejects.toThrow(
      /Méthode/,
    );
    expect(fake.reads).not.toContain("admin:rides");
    expect(fake.writes).toEqual([]);
  });
  it("refuse un document déposé dans le dossier d’un autre chauffeur", async () => {
    fake.role = "driver";
    await expect(
      handleVtc(
        {
          path: "/api/drivers/me/documents",
          method: "POST",
          body: { type: "identity", date: "2030-01-01", path: "other/identity.pdf" },
        },
        context(),
      ),
    ).rejects.toThrow(/Fichier invalide/);
    expect(fake.writes).toEqual([]);
  });
  it("ignore une position reçue hors ligne et sans course", async () => {
    fake.role = "driver";
    fake.ride = null;
    expect(
      await handleVtc(
        { path: "/api/drivers/location", method: "POST", body: { lat: 48, lng: 7 } },
        context(),
      ),
    ).toMatchObject({ ignored: true });
    expect(fake.writes).toEqual([]);
  });
  it("efface la position au passage hors ligne", async () => {
    fake.role = "driver";
    fake.ride = null;
    fake.online = true;
    await handleVtc(
      { path: "/api/drivers/me/status", method: "POST", body: { online: false } },
      context(),
    );
    expect(fake.writes).toContainEqual({
      table: "drivers",
      value: expect.objectContaining({ is_online: false, location: null }),
    });
  });
  it("enregistre la demande de facture du participant sans toucher au prix", async () => {
    fake.ride = {
      id: "private",
      rider_id: "self",
      driver_id: "different",
      status: "completed",
      fare: { total: 42 },
    };
    await handleVtc({ path: "/api/rides/private/invoice", method: "POST" }, context());
    expect(fake.writes).toEqual([
      {
        table: "contact_messages",
        value: expect.objectContaining({ email: "self@example.test", topic: "payments" }),
      },
    ]);
    expect(fake.ride.fare).toEqual({ total: 42 });
  });
  it("suit la course passager d’un chauffeur sur l’écran passager", async () => {
    fake.role = "driver";
    fake.ride = null;
    await handleVtc({ path: "/api/rides/active?view=rider" }, context());
    expect(fake.filters).toContainEqual({ table: "rides", key: "rider_id", value: "self" });
    expect(fake.filters).not.toContainEqual({ table: "rides", key: "driver_id", value: "self" });
  });
  it("permet le suivi passager à un administrateur sans ouvrir les courses d’autres clients", async () => {
    fake.role = "admin";
    fake.ride = null;
    await handleVtc({ path: "/api/rides/active?view=rider" }, context());
    expect(fake.filters).toContainEqual({ table: "rides", key: "rider_id", value: "self" });
  });
});
