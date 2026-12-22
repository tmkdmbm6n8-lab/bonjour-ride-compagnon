import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/jobs/destination-offers")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { refreshDestinationOffers, runReservations } = await import("@/lib/vtc.server");
        await runReservations(supabaseAdmin).catch((error: unknown) => console.error("Réservations", error));
        const checked = await refreshDestinationOffers(supabaseAdmin);
        return Response.json({ checked });
      },
    },
  },
});
