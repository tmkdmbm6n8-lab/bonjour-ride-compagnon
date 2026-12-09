ALTER TABLE public.ride_approach_samples ADD COLUMN baseline_route jsonb;
CREATE OR REPLACE FUNCTION public.purge_expired_personal_data() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE rides SET messages = '[]'::jsonb
   WHERE messages <> '[]'::jsonb AND created_at < now() - interval '1 year';
  UPDATE rides SET
    pickup = jsonb_build_object('address','Adresse supprimée','lat',round((pickup->>'lat')::numeric,2),'lng',round((pickup->>'lng')::numeric,2),'anonymized',true),
    dropoff = jsonb_build_object('address','Adresse supprimée','lat',round((dropoff->>'lat')::numeric,2),'lng',round((dropoff->>'lng')::numeric,2),'anonymized',true),
    route = jsonb_build_object('distanceMeters',route->'distanceMeters','durationSeconds',route->'durationSeconds','geometry',
      jsonb_build_array(jsonb_build_array(round((pickup->>'lng')::numeric,2),round((pickup->>'lat')::numeric,2)),
                       jsonb_build_array(round((dropoff->>'lng')::numeric,2),round((dropoff->>'lat')::numeric,2)))),
    pin = ''
   WHERE created_at < now() - interval '3 years' AND NOT (pickup ? 'anonymized');
  DELETE FROM chained_ride_offers WHERE created_at < now() - interval '3 years';
  DELETE FROM wallet_transactions WHERE created_at < now() - interval '10 years';
  DELETE FROM wallet_transactions WHERE ride_id IN (SELECT id FROM rides WHERE created_at < now() - interval '10 years');
  DELETE FROM rides WHERE created_at < now() - interval '10 years';
  UPDATE ride_archives SET contacts = NULL, booking = NULL, personal_erased_at = now()
    WHERE personal_erased_at IS NULL AND NOT legal_hold AND personal_expires_at <= now();
  DELETE FROM ride_archive_access WHERE ride_id IN (SELECT ride_id FROM ride_archives WHERE NOT legal_hold AND accounting_expires_at <= now());
  DELETE FROM ride_archives WHERE NOT legal_hold AND accounting_expires_at <= now();
  DELETE FROM ride_archive_access WHERE created_at < now() - interval '10 years';
  DELETE FROM contact_messages WHERE created_at < now() - interval '3 years';
  UPDATE drivers SET location = NULL
   WHERE is_online = false AND location IS NOT NULL AND updated_at < now() - interval '24 hours';
  DELETE FROM road_alerts WHERE kind = 'police' AND last_confirmed_at < now() - interval '2 hours';
  DELETE FROM driver_invitation_claims WHERE claim_expires_at < now() - interval '1 day';
  DELETE FROM driver_private_invitations WHERE expires_at < now() - interval '1 day'
    AND NOT EXISTS (SELECT 1 FROM driver_invitation_claims c WHERE c.invitation_id = driver_private_invitations.id);
  PERFORM public.purge_cancellation_data();
END $$;
REVOKE ALL ON FUNCTION public.purge_expired_personal_data() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_personal_data() TO service_role;