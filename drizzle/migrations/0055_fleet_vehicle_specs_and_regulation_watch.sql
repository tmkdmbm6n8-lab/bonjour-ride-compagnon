ALTER TABLE public.sd_fleet_vehicles ADD COLUMN IF NOT EXISTS specs jsonb;

CREATE OR REPLACE FUNCTION public.sd_check_vehicle_specs()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  s jsonb := NEW.specs;
  reg text;
  seats numeric;
  doors numeric;
  len numeric;
  wid numeric;
  pow numeric;
  first_reg date;
  thermal boolean;
BEGIN
  IF s IS NULL THEN RETURN NEW; END IF;
  IF jsonb_typeof(s) <> 'object' THEN RAISE EXCEPTION 'Caractéristiques du véhicule invalides'; END IF;
  thermal := (s->>'energy') IN ('Essence', 'Diesel');
  BEGIN
    seats := (s->>'seats')::numeric;
    IF thermal THEN
      doors := (s->>'doors')::numeric;
      len := (s->>'length')::numeric;
      wid := (s->>'width')::numeric;
      pow := (s->>'power')::numeric;
      reg := trim(s->>'firstRegistration');
      IF reg ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN first_reg := left(reg, 10)::date;
      ELSIF reg ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' THEN first_reg := to_date(reg, 'DD/MM/YYYY');
      END IF;
    END IF;
  EXCEPTION WHEN data_exception THEN
    RAISE EXCEPTION 'Caractéristiques du véhicule invalides';
  END;

  IF seats IS NULL OR seats NOT BETWEEN 4 AND 9 THEN
    RAISE EXCEPTION 'Véhicule hors normes VTC : 4 à 9 places requises';
  END IF;
  IF thermal THEN
    IF first_reg IS NULL OR first_reg <= (timezone('Europe/Paris', now())::date - interval '7 years')::date THEN
      RAISE EXCEPTION 'Véhicule hors normes VTC : première immatriculation de moins de 7 ans requise';
    END IF;
    IF doors IS NULL OR doors < 4 THEN RAISE EXCEPTION 'Véhicule hors normes VTC : 4 portes minimum'; END IF;
    IF len IS NULL OR len < 4.5 THEN RAISE EXCEPTION 'Véhicule hors normes VTC : longueur minimale 4,50 m'; END IF;
    IF wid IS NULL OR wid < 1.7 THEN RAISE EXCEPTION 'Véhicule hors normes VTC : largeur minimale 1,70 m'; END IF;
    IF pow IS NULL OR pow < 84 THEN RAISE EXCEPTION 'Véhicule hors normes VTC : puissance minimale 84 kW'; END IF;
  END IF;
  RETURN NEW;
END $function$;

REVOKE ALL ON FUNCTION public.sd_check_vehicle_specs() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sd_fleet_vehicle_specs_check ON public.sd_fleet_vehicles;
CREATE TRIGGER sd_fleet_vehicle_specs_check
  BEFORE INSERT OR UPDATE OF specs ON public.sd_fleet_vehicles
  FOR EACH ROW EXECUTE FUNCTION public.sd_check_vehicle_specs();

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
        'specs', v.specs
      ) ORDER BY v.model, v.plate), '[]')
      FROM public.sd_fleet_vehicles v
      WHERE v.fleet_id = fleet
    )
  );
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Ce véhicule, chauffeur ou gérant est déjà affecté.';
END $function$;

CREATE TABLE public.vtc_regulation_checks (
  id text PRIMARY KEY,
  checked_at timestamptz,
  changed_at timestamptz,
  reviewed_at timestamptz,
  ok boolean,
  error text,
  hash text,
  sentences jsonb,
  added jsonb,
  removed jsonb
);
REVOKE ALL ON public.vtc_regulation_checks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vtc_regulation_checks TO service_role;
ALTER TABLE public.vtc_regulation_checks ENABLE ROW LEVEL SECURITY;