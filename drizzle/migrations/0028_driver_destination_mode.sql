BEGIN;

CREATE TABLE public.driver_destination_modes (
  user_id uuid PRIMARY KEY REFERENCES public.drivers(user_id) ON DELETE CASCADE,
  quota_day date NOT NULL,
  activations smallint NOT NULL CHECK (activations BETWEEN 0 AND 2),
  activation_id uuid,
  target jsonb,
  CHECK ((activation_id IS NULL) = (target IS NULL))
);
ALTER TABLE public.driver_destination_modes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_destination_modes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.driver_destination_modes TO service_role;

ALTER TABLE public.rides DROP CONSTRAINT IF EXISTS rides_dispatch_phase_check;
ALTER TABLE public.rides ADD CONSTRAINT rides_dispatch_phase_check
  CHECK (dispatch_phase IN ('private', 'destination', 'priority', 'nearest', 'broadcast'));
ALTER TABLE public.rides ADD COLUMN destination_activation_id uuid, ADD COLUMN destination_driver_id uuid;
ALTER TABLE public.rides ADD CONSTRAINT searching_destination_has_target CHECK (
  status <> 'searching' OR dispatch_phase IS DISTINCT FROM 'destination'
  OR (destination_activation_id IS NOT NULL AND destination_driver_id IS NOT NULL)
);
CREATE INDEX rides_destination_pending ON public.rides(offer_expires_at)
  WHERE status = 'searching' AND destination_activation_id IS NOT NULL;
CREATE INDEX rides_destination_target ON public.rides(offer_driver_id)
  WHERE status = 'searching' AND dispatch_phase = 'destination';

CREATE FUNCTION public.destination_reached(fix jsonb, target jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE WHEN jsonb_typeof(fix->'lat') = 'number'
    AND jsonb_typeof(fix->'lng') = 'number'
    AND abs((fix->>'lat')::double precision) <= 90
    AND abs((fix->>'lng')::double precision) <= 180
  THEN
    2 * 6371000 * asin(least(1, sqrt(
      power(sin(radians((fix->>'lat')::double precision - (target->>'lat')::double precision) / 2), 2)
      + cos(radians((fix->>'lat')::double precision)) * cos(radians((target->>'lat')::double precision))
        * power(sin(radians((fix->>'lng')::double precision - (target->>'lng')::double precision) / 2), 2)
    ))) <= 300
  ELSE false END;
$$;

CREATE FUNCTION public.set_driver_destination(
  p_driver uuid, p_action text, p_target jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  driver public.drivers;
  mode public.driver_destination_modes;
  paris_day date;
BEGIN
  IF p_action = 'activate' THEN
    SELECT * INTO driver FROM public.drivers WHERE user_id = p_driver FOR SHARE;
    IF NOT FOUND OR NOT driver.is_approved THEN
      RAISE EXCEPTION 'Votre inscription doit être approuvée';
    END IF;
    IF jsonb_typeof(p_target->'lat') IS DISTINCT FROM 'number'
       OR jsonb_typeof(p_target->'lng') IS DISTINCT FROM 'number'
       OR jsonb_typeof(p_target->'address') IS DISTINCT FROM 'string'
       OR abs((p_target->>'lat')::numeric) > 90 OR abs((p_target->>'lng')::numeric) > 180
       OR length(btrim(p_target->>'address')) NOT BETWEEN 1 AND 300 THEN
      RAISE EXCEPTION 'Destination invalide';
    END IF;
    IF driver.is_online AND public.destination_reached(driver.location, p_target) THEN
      RAISE EXCEPTION 'Vous êtes déjà à proximité de cette destination';
    END IF;
    INSERT INTO public.driver_destination_modes(user_id, quota_day, activations)
      VALUES (p_driver, (clock_timestamp() AT TIME ZONE 'Europe/Paris')::date, 0)
      ON CONFLICT (user_id) DO NOTHING;
    SELECT * INTO mode FROM public.driver_destination_modes WHERE user_id = p_driver FOR UPDATE;
    paris_day := (clock_timestamp() AT TIME ZONE 'Europe/Paris')::date;
    IF mode.target IS DISTINCT FROM p_target AND mode.target IS NOT NULL THEN
      RAISE EXCEPTION 'Désactivez d’abord votre destination actuelle';
    ELSIF mode.target IS NULL THEN
      IF mode.quota_day = paris_day AND mode.activations >= 2 THEN
        RAISE EXCEPTION 'Vous avez utilisé vos deux activations du jour';
      END IF;
      UPDATE public.driver_destination_modes
        SET quota_day = paris_day,
            activations = CASE WHEN quota_day = paris_day THEN activations + 1 ELSE 1 END,
            activation_id = gen_random_uuid(), target = p_target
        WHERE user_id = p_driver RETURNING * INTO mode;
    END IF;
  ELSIF p_action = 'deactivate' THEN
    UPDATE public.driver_destination_modes SET activation_id = NULL, target = NULL
      WHERE user_id = p_driver RETURNING * INTO mode;
  ELSIF p_action = 'arrival' THEN
    UPDATE public.driver_destination_modes SET activation_id = NULL, target = NULL
      WHERE user_id = p_driver AND activation_id IS NOT NULL
        AND public.destination_reached(p_target, target);
    SELECT * INTO mode FROM public.driver_destination_modes WHERE user_id = p_driver;
  ELSIF p_action = 'status' THEN
    SELECT * INTO mode FROM public.driver_destination_modes WHERE user_id = p_driver;
  ELSE
    RAISE EXCEPTION 'Action invalide';
  END IF;
  paris_day := (clock_timestamp() AT TIME ZONE 'Europe/Paris')::date;
  RETURN jsonb_build_object('active', mode.activation_id IS NOT NULL, 'target', mode.target,
    'remaining', CASE WHEN mode.quota_day = paris_day THEN 2 - mode.activations ELSE 2 END);
END;
$$;
REVOKE ALL ON FUNCTION public.set_driver_destination(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_driver_destination(uuid,text,jsonb) TO service_role;

CREATE FUNCTION public.clear_reached_destination()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.location IS NOT NULL THEN
    UPDATE public.driver_destination_modes SET activation_id = NULL, target = NULL
      WHERE user_id = NEW.user_id AND activation_id IS NOT NULL
        AND public.destination_reached(NEW.location, target);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER driver_destination_arrival AFTER UPDATE OF location ON public.drivers
  FOR EACH ROW WHEN (OLD.location IS DISTINCT FROM NEW.location)
  EXECUTE FUNCTION public.clear_reached_destination();

-- Recheck the winner after routing returns and start the lease at the database clock.
CREATE FUNCTION public.guard_destination_assignment()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.drivers WHERE user_id = NEW.offer_driver_id AND is_online AND is_approved FOR SHARE;
  IF NOT FOUND OR NEW.offer_driver_id = NEW.rider_id
     OR NEW.offer_driver_id = ANY(NEW.declined)
     OR EXISTS (
       SELECT 1 FROM public.rides WHERE
         (driver_id = NEW.offer_driver_id AND status IN ('accepted','arrived','in_progress'))
         OR (rider_id = NEW.offer_driver_id AND status IN ('searching','accepted','arrived','in_progress'))
     ) THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.driver_destination_modes WHERE user_id = NEW.offer_driver_id
    AND activation_id = NEW.destination_activation_id FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  NEW.offer_expires_at := clock_timestamp() + interval '45 seconds';
  RETURN NEW;
END;
$$;
CREATE TRIGGER ride_destination_assignment BEFORE UPDATE OF dispatch_phase ON public.rides
  FOR EACH ROW WHEN (NEW.dispatch_phase = 'destination' AND OLD.dispatch_phase IS DISTINCT FROM NEW.dispatch_phase)
  EXECUTE FUNCTION public.guard_destination_assignment();

-- The conditional UPDATE still serializes claim/decline/redistribution on the ride.
-- Share locks serialize eligibility against going offline and deactivating the mode.
CREATE FUNCTION public.guard_destination_acceptance()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.drivers WHERE user_id = NEW.driver_id AND is_online AND is_approved FOR SHARE;
  IF NOT FOUND OR NEW.driver_id IS DISTINCT FROM OLD.offer_driver_id
     OR OLD.offer_expires_at IS NULL OR NEW.driver_id = ANY(OLD.declined)
     OR EXISTS (
       SELECT 1 FROM public.rides WHERE rider_id = NEW.driver_id
       AND status IN ('searching','accepted','arrived','in_progress')
     ) THEN
    RAISE EXCEPTION 'Cette demande n’est plus disponible';
  END IF;
  PERFORM 1 FROM public.driver_destination_modes WHERE user_id = NEW.driver_id
    AND activation_id = OLD.destination_activation_id FOR SHARE;
  IF NOT FOUND OR OLD.offer_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'Cette demande n’est plus disponible';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ride_destination_acceptance BEFORE UPDATE OF status ON public.rides
  FOR EACH ROW WHEN (OLD.status = 'searching' AND OLD.dispatch_phase = 'destination' AND NEW.status = 'accepted')
  EXECUTE FUNCTION public.guard_destination_acceptance();

CREATE FUNCTION public.clear_destination_offer_references()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  NEW.destination_activation_id := NULL;
  NEW.destination_driver_id := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ride_destination_clear_references BEFORE UPDATE OF status ON public.rides
  FOR EACH ROW WHEN (OLD.status = 'searching' AND NEW.status <> 'searching'
    AND OLD.destination_activation_id IS NOT NULL)
  EXECUTE FUNCTION public.clear_destination_offer_references();

CREATE OR REPLACE FUNCTION public.decline_ride_offer(_ride uuid, _driver uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  UPDATE public.rides
     SET declined = CASE WHEN _driver = ANY(declined) THEN declined ELSE array_append(declined, _driver) END,
         offer_driver_id = CASE WHEN offer_driver_id = _driver THEN NULL ELSE offer_driver_id END
   WHERE id = _ride AND status = 'searching'
     AND dispatch_phase IS DISTINCT FROM 'destination';
$$;
REVOKE ALL ON FUNCTION public.decline_ride_offer(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decline_ride_offer(uuid,uuid) TO service_role;

CREATE FUNCTION public.decline_destination_offer(_ride uuid, _driver uuid, _expires timestamptz)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  WITH declined_offer AS (
    UPDATE public.rides SET declined = array_append(declined, _driver), offer_driver_id = NULL
    WHERE id = _ride AND status = 'searching' AND dispatch_phase = 'destination'
      AND offer_driver_id = _driver AND offer_expires_at = _expires AND offer_expires_at > clock_timestamp()
    RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM declined_offer);
$$;
REVOKE ALL ON FUNCTION public.decline_destination_offer(uuid,uuid,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decline_destination_offer(uuid,uuid,timestamptz) TO service_role;

COMMIT;
