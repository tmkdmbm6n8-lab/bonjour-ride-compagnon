// Removes every load-test account (public.load_test_accounts) with its rides, favorites and Gold rows.
// Dry run by default; pass --confirm to delete. Run from the project sandbox: `bun scripts/cleanup-load-test.mjs`.
// Stripe test-mode Gold subscriptions are not touched: they are set to end by themselves and move no money.
import { createClient } from "@supabase/supabase-js";

const confirm = process.argv.includes("--confirm");
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const accounts = must(await db.from("load_test_accounts").select("user_id,kind").limit(1000));
const ids = accounts.map((a) => a.user_id);
const count = async (table, column) => {
  let total = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const { count: n, error } = await db.from(table).select("*", { count: "exact", head: true }).in(column, ids.slice(i, i + 100));
    if (error) throw new Error(`${table}: ${error.message}`);
    total += n || 0;
  }
  return total;
};
console.log({
  accounts: ids.length,
  ridesAsRider: await count("rides", "rider_id"),
  ridesAsDriver: await count("rides", "driver_id"),
  favorites: await count("rider_favorite_drivers", "rider_id"),
  goldRows: await count("driver_gold_subscriptions", "driver_id"),
  walletLines: await count("wallet_transactions", "user_id"),
});
if (!confirm) {
  console.log("Dry run: nothing deleted. Add --confirm to delete.");
  process.exit(0);
}
// A test ride still running would leave the account half-deleted: close them first.
for (let i = 0; i < ids.length; i += 100) {
  must(await db.from("rides").update({ status: "cancelled", dispatch_phase: null, offer_driver_id: null, offer_expires_at: null })
    .eq("load_test", true).in("rider_id", ids.slice(i, i + 100)).in("status", ["searching", "queued", "accepted", "arrived", "in_progress"]).select("id"));
}
const failures = [];
let done = 0;
for (const id of ids) {
  try {
    must(await db.from("driver_gold_subscriptions").delete().eq("driver_id", id));
    must(await db.rpc("admin_delete_account", { _user: id }));
    must(await db.from("push_tokens").delete().eq("user_id", id));
    const { error } = await db.auth.admin.deleteUser(id);
    if (error && !/not.?found/i.test(error.message)) throw new Error(error.message);
    must(await db.from("load_test_accounts").delete().eq("user_id", id));
    done += 1;
    if (done % 50 === 0) console.log(`Deleted ${done}/${ids.length}`);
  } catch (error) {
    failures.push({ id, error: error.message });
  }
}
console.log(JSON.stringify({ deleted: done, failures }));
if (failures.length) process.exitCode = 1;
