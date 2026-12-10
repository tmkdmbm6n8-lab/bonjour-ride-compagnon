import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { z } from "zod";

export const Route = createFileRoute("/api/public/jobs/connect-reconciliation")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const input = z
          .object({
            kind: z.literal("connect-reconciliation"),
            environment: z.enum(["sandbox", "live"]),
          })
          .strict()
          .safeParse(await request.json().catch(() => null));
        if (!input.success) return Response.json({ error: "Requête invalide" }, { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { createStripeClient } = await import("@/lib/stripe.server");
        const { reconcileConnect } = await import("@/lib/connect-payouts.server");
        const result = await reconcileConnect(
          supabaseAdmin,
          createStripeClient(input.data.environment),
          input.data.environment,
        );
        return Response.json(result);
      },
    },
  },
});
