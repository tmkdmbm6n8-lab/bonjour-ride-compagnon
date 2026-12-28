import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';
import { shouldCloseLiveActivityOffer } from '@/lib/live-activity-offers';

export const Route = createFileRoute('/api/public/jobs/live-activity-expiry')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;

        const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
        // Réservations et trajets récurrents : même rendez-vous d'une minute.
        const { runReservations, refreshDestinationOffers, serverBusy } = await import('@/lib/vtc.server');
        await runReservations(supabaseAdmin).catch((error: unknown) => console.error('Réservations', error));
        await refreshDestinationOffers(supabaseAdmin).catch((error: unknown) => console.error('Recherches en cours', error));
        // Voiture arrêtée pendant une course : vérifié ici aussi, un téléphone immobile n'envoie presque rien. Serveur chargé : au prochain tour.
        if (!serverBusy()) {
          const { checkStops } = await import('@/lib/ride-stop-check.server');
          await checkStops(supabaseAdmin).catch((error: unknown) => console.error('Arrêts prolongés', error));
        }
        const { endRideOfferLiveActivities } = await import('@/lib/vtc-push.server');
        const { data: activities, error } = await supabaseAdmin
          .from('live_activity_update_tokens')
          .select('ride_id,user_id,device_id')
          .order('updated_at')
          .limit(200);
        if (error) return Response.json({ error: 'Lecture impossible' }, { status: 500 });
        if (!activities?.length) return Response.json({ checked: 0, closureAttempts: 0 });

        const rideIds = [...new Set(activities.map(({ ride_id }) => ride_id))];
        const { data: rides, error: rideError } = await supabaseAdmin
          .from('rides')
          .select('id,rider_id,status,offer_expires_at,declined,is_test,dispatch_phase,dispatch_windows')
          .in('id', rideIds);
        if (rideError) return Response.json({ error: 'Lecture des offres impossible' }, { status: 500 });

        const ridesById = new Map((rides ?? []).map((ride) => [String(ride.id), ride]));
        const closedPairs = new Set<string>();
        for (const { ride_id, user_id, device_id } of activities) {
          const pair = `${ride_id}:${user_id}:${device_id || ''}`;
          if (closedPairs.has(pair) || !shouldCloseLiveActivityOffer(ridesById.get(ride_id), user_id)) continue;
          closedPairs.add(pair);
          await endRideOfferLiveActivities(supabaseAdmin, ride_id, user_id, device_id || undefined);
        }
        return Response.json({ checked: activities.length, closureAttempts: closedPairs.size });
      },
    },
  },
});
