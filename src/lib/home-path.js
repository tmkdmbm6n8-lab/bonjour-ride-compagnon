import { supabase } from "@/integrations/supabase/client";

/** Espace de l'utilisateur connecté : flotte, chauffeur, admin ou client. */
export async function homePath(user) {
  const usual = user?.role === "driver" ? "/driver/dashboard" : user?.role === "admin" ? "/admin/dashboard" : "/dashboard";
  try {
    const { data } = await supabase.rpc("sd_fleet", { action: "owner" });
    return data === true ? "/contact?topic=fleet" : usual;
  } catch {
    return usual;
  }
}
