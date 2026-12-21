import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

/** Appelée le 1er de chaque mois par la tâche planifiée de la base. */
export const Route = createFileRoute('/api/public/jobs/vtc-regulations')({
  server: { handlers: { POST: async ({ request }) => {
    const failure = await authenticateCronRequest(request);
    if (failure) return failure;
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { checkRegulations } = await import('@/lib/vtc-regulations.server');
    return Response.json(await checkRegulations(supabaseAdmin));
  } } },
});
