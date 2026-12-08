import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

const input = z.object({ rideId: z.string().uuid(), expectedAt: z.string().datetime() }).strict();

export const Route = createFileRoute('/api/public/jobs/dispatch-window')({
  server: { handlers: { POST: async ({ request }) => {
    const failure = await authenticateCronRequest(request);
    if (failure) return failure;
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'Requête invalide' }, { status: 400 });
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { advanceIndividualDispatch } = await import('@/lib/vtc.server');
    const result = await advanceIndividualDispatch(supabaseAdmin, parsed.data.rideId, parsed.data.expectedAt);
    return Response.json(result, { status: result.early ? 409 : 200 });
  } } },
});