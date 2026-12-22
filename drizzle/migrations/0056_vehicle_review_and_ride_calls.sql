-- 1. Colonnes de validation
ALTER TABLE public.sd_fleet_vehicles
  ADD COLUMN status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','refused')),
  ADD COLUMN reason text NOT NULL DEFAULT '',
  ADD COLUMN photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN submitted_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN reviewed_at timestamptz;

-- 2. Remise en vérification à chaque écriture de la plaque
CREATE OR REPLACE FUNCTION public.sd_reset_vehicle_review()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  NEW.status := 'pending';
  NEW.reason := '';
  NEW.reviewed_at := NULL;
  NEW.submitted_at := now();
  RETURN NEW;
END $function$;

CREATE TRIGGER sd_fleet_vehicle_review_1_reset
  BEFORE INSERT OR UPDATE OF plate ON public.sd_fleet_vehicles
  FOR EACH ROW EXECUTE FUNCTION public.sd_reset_vehicle_review();

-- 3. Attribution interdite sans validation
CREATE OR REPLACE FUNCTION public.sd_guard_vehicle_assignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.driver_id IS NOT NULL AND NEW.driver_id IS DISTINCT FROM OLD.driver_id AND NEW.status <> 'approved' THEN
    RAISE EXCEPTION 'Ce véhicule est en cours de vérification par StrasDrive';
  END IF;
  RETURN NEW;
END $function$;

CREATE TRIGGER sd_fleet_vehicle_review_2_assign
  BEFORE UPDATE OF driver_id ON public.sd_fleet_vehicles
  FOR EACH ROW EXECUTE FUNCTION public.sd_guard_vehicle_assignment();

-- 4. sd_fleet : status, reason, photos dans la liste des véhicules
CREATE OR REPLACE FUNCTION public.sd_fleet(action text DEFAULT 'view'::text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  me uuid := auth.uid();
  fleet uuid;
  target uuid;
  manager boolean;
  member public.sd_fleet_drivers%rowtype;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connexion requise'; END IF;

  IF action = 'activate' THEN
    IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = me AND role = 'admin') THEN
      RAISE EXCEPTION 'Accès administrateur requis';
    END IF;
    SELECT id INTO target FROM auth.users WHERE lower(email) = lower(trim(payload->>'email')) AND email_confirmed_at IS NOT NULL;
    IF target IS NULL THEN RAISE EXCEPTION 'Le gérant doit avoir un compte avec un e-mail confirmé'; END IF;
    IF coalesce(length(trim(payload->>'name')), 0) NOT BETWEEN 2 AND 150 THEN RAISE EXCEPTION 'Nom de société invalide'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(target::text, 0));
    IF EXISTS(SELECT 1 FROM public.sd_fleet_drivers WHERE driver_id = target) THEN RAISE EXCEPTION 'Ce compte est déjà rattaché'; END IF;
    INSERT INTO public.sd_fleets(name, owner_id) VALUES(trim(payload->>'name'), target);
    RETURN jsonb_build_object('ok', true);
  END IF;

  SELECT id INTO fleet FROM public.sd_fleets WHERE owner_id = me;
  manager := fleet IS NOT NULL;
  IF action = 'owner' THEN RETURN to_jsonb(manager); END IF;

  IF NOT manager THEN
    SELECT * INTO member FROM public.sd_fleet_drivers WHERE driver_id = me FOR UPDATE;
    IF member.driver_id IS NULL THEN RETURN jsonb_build_object('role', 'none'); END IF;
    IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = me AND role = 'driver') THEN
      RAISE EXCEPTION 'Accès chauffeur requis';
    END IF;
    fleet := member.fleet_id;
    IF NOT member.accepted THEN
      IF action = 'accept' THEN UPDATE public.sd_fleet_drivers SET accepted = true WHERE driver_id = me;
      ELSIF action = 'decline' THEN DELETE FROM public.sd_fleet_drivers WHERE driver_id = me; RETURN jsonb_build_object('role', 'none');
      ELSE RETURN jsonb_build_object('role', 'invited', 'name', (SELECT name FROM public.sd_fleets WHERE id = fleet));
      END IF;
    END IF;
  END IF;

  IF action = 'invite' AND manager THEN
    SELECT u.id INTO target FROM auth.users u JOIN public.user_roles r ON r.user_id = u.id AND r.role = 'driver'
      WHERE lower(u.email) = lower(trim(payload->>'email')) AND u.email_confirmed_at IS NOT NULL;
    IF target IS NULL THEN RAISE EXCEPTION 'Aucun compte chauffeur confirmé pour cet e-mail'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(target::text, 0));
    IF EXISTS(SELECT 1 FROM public.sd_fleets WHERE owner_id = target) THEN RAISE EXCEPTION 'Ce compte gère déjà une flotte'; END IF;
    INSERT INTO public.sd_fleet_drivers(driver_id, fleet_id) VALUES(target, fleet);
  ELSIF action = 'vehicle' AND manager THEN
    IF coalesce(length(trim(payload->>'model')), 0) NOT BETWEEN 1 AND 100 OR coalesce(regexp_replace(upper(payload->>'plate'), '[ -]', '', 'g'), '') !~ '^[A-Z0-9]{2,15}$' THEN
      RAISE EXCEPTION 'Véhicule ou plaque invalide';
    END IF;
    INSERT INTO public.sd_fleet_vehicles(fleet_id, model, plate) VALUES(fleet, trim(payload->>'model'), regexp_replace(upper(payload->>'plate'), '[ -]', '', 'g'));
  ELSIF action = 'remove' AND manager THEN
    target := (payload->>'driver')::uuid;
    PERFORM 1 FROM public.sd_fleet_drivers WHERE driver_id = target AND fleet_id = fleet FOR UPDATE;
    UPDATE public.sd_fleet_vehicles SET driver_id = null WHERE driver_id = target AND fleet_id = fleet;
    DELETE FROM public.sd_fleet_drivers WHERE driver_id = target AND fleet_id = fleet;
  ELSIF action = 'claim' AND NOT manager THEN
    IF EXISTS(SELECT 1 FROM public.sd_fleet_vehicles WHERE id = (payload->>'id')::uuid AND fleet_id = fleet AND specs IS NULL) THEN
      RAISE EXCEPTION 'Caractéristiques du véhicule à compléter par le gérant';
    END IF;
    UPDATE public.sd_fleet_vehicles SET driver_id = me WHERE id = (payload->>'id')::uuid AND fleet_id = fleet AND driver_id IS NULL AND specs IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ce véhicule est déjà pris ou indisponible'; END IF;
  ELSIF action = 'release' THEN
    UPDATE public.sd_fleet_vehicles SET driver_id = null WHERE id = (payload->>'id')::uuid AND fleet_id = fleet AND driver_id = (payload->>'driver')::uuid AND (manager OR driver_id = me);
    IF NOT FOUND THEN RAISE EXCEPTION 'Cette affectation a changé'; END IF;
  ELSIF action NOT IN ('view', 'accept') THEN
    RAISE EXCEPTION 'Action non autorisée';
  END IF;

  RETURN jsonb_build_object(
    'role', CASE WHEN manager THEN 'manager' ELSE 'driver' END,
    'me', me,
    'name', (SELECT name FROM public.sd_fleets WHERE id = fleet),
    'today', CASE WHEN manager THEN (
      SELECT jsonb_build_object(
        'count', count(*),
        'gross', coalesce(sum((r.fare->>'total')::numeric), 0),
        'net', coalesce(sum((r.fare->>'driverEarnings')::numeric), 0)
      )
      FROM public.sd_fleet_trips ft
      JOIN public.rides r ON r.id = ft.ride_id
      WHERE ft.fleet_id = fleet AND r.status = 'completed' AND timezone('Europe/Paris', r.completed_at)::date = timezone('Europe/Paris', now())::date
    ) END,
    'drivers', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', d.driver_id,
        'name', coalesce(p.name, 'Chauffeur'),
        'accepted', d.accepted,
        'online', d.accepted AND coalesce(dr.is_online, false),
        'location', CASE WHEN d.accepted AND dr.is_online THEN dr.location END
      ) ORDER BY p.name), '[]')
      FROM public.sd_fleet_drivers d
      LEFT JOIN public.profiles p ON p.id = d.driver_id
      LEFT JOIN public.drivers dr ON dr.user_id = d.driver_id
      WHERE d.fleet_id = fleet AND (manager OR d.driver_id = me)
    ),
    'vehicles', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', v.id,
        'model', v.model,
        'plate', v.plate,
        'taken', v.driver_id IS NOT NULL,
        'driver', CASE WHEN manager OR v.driver_id = me THEN v.driver_id END,
        'specs', v.specs,
        'status', v.status,
        'reason', v.reason,
        'photos', v.photos
      ) ORDER BY v.model, v.plate), '[]')
      FROM public.sd_fleet_vehicles v
      WHERE v.fleet_id = fleet
    )
  );
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Ce véhicule, chauffeur ou gérant est déjà affecté.';
END $function$;

-- 6. Véhicules des chauffeurs
CREATE TABLE public.driver_vehicle_requests (
  user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
  plate text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','refused')),
  reason text NOT NULL DEFAULT '',
  model text NOT NULL DEFAULT '',
  specs jsonb,
  photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
REVOKE ALL ON public.driver_vehicle_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.driver_vehicle_requests TO service_role;
ALTER TABLE public.driver_vehicle_requests ENABLE ROW LEVEL SECURITY;

REVOKE UPDATE (vehicle) ON public.drivers FROM authenticated;

-- 7. Appels vocaux
CREATE TABLE public.ride_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES public.rides ON DELETE CASCADE,
  caller_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing','active','ended','missed','declined')),
  offer text,
  answer text,
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz
);
CREATE UNIQUE INDEX ride_calls_open_ride_key ON public.ride_calls (ride_id) WHERE status IN ('ringing','active');
CREATE INDEX ride_calls_ride_id_idx ON public.ride_calls (ride_id);
CREATE INDEX ride_calls_caller_id_idx ON public.ride_calls (caller_id);
CREATE INDEX ride_calls_callee_id_idx ON public.ride_calls (callee_id);
CREATE INDEX ride_calls_created_at_idx ON public.ride_calls (created_at);
REVOKE ALL ON public.ride_calls FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ride_calls TO service_role;
ALTER TABLE public.ride_calls ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.call_devices (
  token text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('ios','android')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX call_devices_user_id_idx ON public.call_devices (user_id);
REVOKE ALL ON public.call_devices FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.call_devices TO service_role;
ALTER TABLE public.call_devices ENABLE ROW LEVEL SECURITY;

-- Purge quotidienne : appels de plus de 14 jours
CREATE OR REPLACE FUNCTION public.purge_expired_personal_data()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  DELETE FROM ride_calls WHERE created_at < now() - interval '14 days';
  PERFORM public.purge_cancellation_data();
END $function$;