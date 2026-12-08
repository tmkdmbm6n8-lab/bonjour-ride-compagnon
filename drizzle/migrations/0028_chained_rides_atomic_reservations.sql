CREATE TABLE public.chained_ride_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  test_only boolean NOT NULL DEFAULT true,
  allowed_driver_ids uuid[] NOT NULL DEFAULT '{}',
  max_remaining_seconds integer NOT NULL DEFAULT 180,
  max_approach_seconds integer NOT NULL DEFAULT 300,
  route_max_age_seconds integer NOT NULL DEFAULT 45,
  delay_release_seconds integer NOT NULL DEFAULT 900,
  delay_grace_seconds integer NOT NULL DEFAULT 180,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.chained_ride_settings TO service_role;
ALTER TABLE public.chained_ride_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.chained_ride_settings (id) VALUES (1);

CREATE TABLE public.chained_ride_offers (
  ride_id uuid NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  current_ride_id uuid NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
  remaining_seconds integer NOT NULL,
  approach_seconds integer NOT NULL,
  approach_distance_meters integer NOT NULL,
  eta_seconds integer NOT NULL,
  route_at timestamptz NOT NULL,
  offered_at timestamptz,
  offer_expires_at timestamptz,
  reserved_at timestamptz,
  promoted_at timestamptz,
  released_at timestamptz,
  release_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ride_id, driver_id)
);
GRANT ALL ON public.chained_ride_offers TO service_role;
ALTER TABLE public.chained_ride_offers ENABLE ROW LEVEL SECURITY;
CREATE INDEX chained_ride_offers_current_idx ON public.chained_ride_offers(current_ride_id);
CREATE INDEX chained_ride_offers_driver_idx ON public.chained_ride_offers(driver_id);
CREATE UNIQUE INDEX one_reserved_chained_driver ON public.chained_ride_offers(driver_id)
  WHERE reserved_at IS NOT NULL AND promoted_at IS NULL AND released_at IS NULL;
CREATE UNIQUE INDEX one_reserved_chained_ride ON public.chained_ride_offers(ride_id)
  WHERE reserved_at IS NOT NULL AND promoted_at IS NULL AND released_at IS NULL;

CREATE UNIQUE INDEX one_queued_driver ON public.rides(driver_id) WHERE status = 'queued';
DROP INDEX IF EXISTS public.one_active_rider;
CREATE UNIQUE INDEX one_active_rider ON public.rides(rider_id)
  WHERE status IN ('searching','accepted','arrived','in_progress','queued') AND NOT is_test;
COMMENT ON INDEX public.one_active_driver IS 'UNCHANGED: at most one accepted, arrived or in_progress ride per driver; queued is a separate reservation.';

CREATE OR REPLACE FUNCTION public.reserve_chained_ride(_ride uuid, _driver uuid, _current uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _next public.rides;
  _active public.rides;
  _offer public.chained_ride_offers;
  _settings public.chained_ride_settings;
  _traffic jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(_driver::text));
  SELECT * INTO _settings FROM public.chained_ride_settings WHERE id = 1 FOR SHARE;
  IF NOT FOUND OR NOT _settings.enabled OR (_settings.test_only AND NOT (_driver = ANY(_settings.allowed_driver_ids))) THEN
    RAISE EXCEPTION 'Les courses enchaînées ne sont pas disponibles';
  END IF;
  PERFORM 1 FROM public.drivers WHERE user_id = _driver AND is_online AND is_approved FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chauffeur indisponible'; END IF;

  SELECT * INTO _active FROM public.rides WHERE id = _current AND driver_id = _driver FOR UPDATE;
  IF NOT FOUND OR _active.status <> 'in_progress' OR _active.is_test THEN
    RAISE EXCEPTION 'La course actuelle ne permet plus un enchaînement';
  END IF;
  _traffic := COALESCE(_active.live_route->'trafficRoute', _active.live_route);
  IF _traffic->>'source' <> 'google' OR COALESCE((_traffic->>'traffic')::boolean, false) IS NOT TRUE
     OR COALESCE((_traffic->>'approximate')::boolean, true) IS NOT FALSE
     OR _traffic->>'status' <> 'in_progress' OR _traffic->>'target' <> 'dropoff'
     OR (_traffic->>'at')::timestamptz < clock_timestamp() - make_interval(secs => _settings.route_max_age_seconds)
     OR (_traffic->>'durationSeconds')::numeric > _settings.max_remaining_seconds THEN
    RAISE EXCEPTION 'Itinéraire actuel indisponible ou périmé';
  END IF;

  SELECT * INTO _next FROM public.rides WHERE id = _ride FOR UPDATE;
  IF NOT FOUND OR _next.status <> 'searching' OR _next.driver_id IS NOT NULL OR _next.is_test OR _next.rider_id = _driver THEN
    RAISE EXCEPTION 'Cette demande n’est plus disponible';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rides WHERE driver_id = _driver AND status = 'queued') THEN
    RAISE EXCEPTION 'Une prochaine course est déjà réservée';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rides WHERE rider_id = _driver
    AND status IN ('searching','accepted','arrived','in_progress','queued') AND NOT is_test) THEN
    RAISE EXCEPTION 'Vous avez une course passager en cours';
  END IF;

  SELECT * INTO _offer FROM public.chained_ride_offers
    WHERE ride_id = _ride AND driver_id = _driver AND current_ride_id = _current FOR UPDATE;
  IF NOT FOUND OR _offer.offered_at IS NULL OR _offer.reserved_at IS NOT NULL OR _offer.released_at IS NOT NULL
     OR _offer.offer_expires_at IS NULL OR _offer.offer_expires_at <= clock_timestamp()
     OR _offer.route_at < clock_timestamp() - make_interval(secs => _settings.route_max_age_seconds)
     OR _offer.remaining_seconds > _settings.max_remaining_seconds
     OR _offer.approach_seconds > _settings.max_approach_seconds THEN
    RAISE EXCEPTION 'Cette offre enchaînée a expiré';
  END IF;
  IF _next.dispatch_windows->>'version' = '2' THEN
    IF NOT public.individual_dispatch_offer_open(_next.dispatch_windows, _driver, _next.declined, clock_timestamp()) THEN
      RAISE EXCEPTION 'Cette demande n’est plus disponible';
    END IF;
  ELSIF _next.offer_expires_at IS NULL OR _next.offer_expires_at <= clock_timestamp()
     OR (_next.offer_driver_id IS NOT NULL AND _next.offer_driver_id <> _driver)
     OR _driver = ANY(_next.declined) THEN
    RAISE EXCEPTION 'Cette demande n’est plus disponible';
  END IF;

  UPDATE public.rides SET
    status = 'queued', driver_id = _driver, accepted_at = NULL,
    offer_driver_id = NULL, offer_expires_at = NULL, dispatch_phase = NULL,
    dispatch_windows = CASE WHEN dispatch_windows->>'version' = '2' THEN jsonb_build_object('version',2,'offers','{}'::jsonb) ELSE dispatch_windows END
  WHERE id = _ride;
  UPDATE public.chained_ride_offers SET reserved_at = clock_timestamp(), updated_at = clock_timestamp(), release_reason = NULL
    WHERE ride_id = _ride AND driver_id = _driver;
  RETURN to_jsonb((SELECT r FROM public.rides r WHERE r.id = _ride));
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_chained_ride(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_chained_ride(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.promote_chained_ride(_driver uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _next public.rides;
  _offer public.chained_ride_offers;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(_driver::text));
  SELECT * INTO _next FROM public.rides WHERE driver_id = _driver AND status = 'queued' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('promoted',false,'reason','no_queued_ride'); END IF;
  IF EXISTS (SELECT 1 FROM public.rides WHERE driver_id = _driver AND status IN ('accepted','arrived','in_progress')) THEN
    RETURN jsonb_build_object('promoted',false,'reason','current_ride_still_active');
  END IF;
  PERFORM 1 FROM public.drivers WHERE user_id = _driver AND is_online AND is_approved FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('promoted',false,'reason','driver_unavailable'); END IF;
  SELECT * INTO _offer FROM public.chained_ride_offers
    WHERE ride_id = _next.id AND driver_id = _driver AND reserved_at IS NOT NULL
      AND promoted_at IS NULL AND released_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Réservation enchaînée introuvable'; END IF;
  PERFORM 1 FROM public.rides WHERE id = _offer.current_ride_id
    AND status IN ('completed','cancelled','no_drivers');
  IF NOT FOUND THEN RETURN jsonb_build_object('promoted',false,'reason','current_ride_still_active'); END IF;

  UPDATE public.rides SET status = 'accepted', accepted_at = clock_timestamp(),
    offer_driver_id = NULL, offer_expires_at = NULL, dispatch_phase = NULL
  WHERE id = _next.id;
  UPDATE public.chained_ride_offers SET promoted_at = clock_timestamp(), updated_at = clock_timestamp()
    WHERE ride_id = _next.id AND driver_id = _driver;
  RETURN jsonb_build_object('promoted',true,'ride',to_jsonb((SELECT r FROM public.rides r WHERE r.id = _next.id)));
END;
$$;
REVOKE ALL ON FUNCTION public.promote_chained_ride(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_chained_ride(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.release_chained_ride(_ride uuid, _driver uuid, _reason text, _cancel boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _next public.rides;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(_driver::text));
  SELECT * INTO _next FROM public.rides WHERE id = _ride AND driver_id = _driver AND status = 'queued' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.chained_ride_offers SET released_at = clock_timestamp(), release_reason = left(_reason,120), updated_at = clock_timestamp()
    WHERE ride_id = _ride AND driver_id = _driver AND reserved_at IS NOT NULL AND promoted_at IS NULL AND released_at IS NULL;
  UPDATE public.rides SET
    status = CASE WHEN _cancel THEN 'cancelled' ELSE 'searching' END,
    driver_id = CASE WHEN _cancel THEN driver_id ELSE NULL END,
    accepted_at = NULL, offer_driver_id = NULL, offer_expires_at = NULL, dispatch_phase = NULL,
    declined = CASE WHEN _cancel OR _driver = ANY(declined) THEN declined ELSE array_append(declined,_driver) END,
    dispatch_windows = CASE WHEN _cancel THEN dispatch_windows WHEN dispatch_windows->>'version' = '2'
      THEN jsonb_build_object('version',2,'offers','{}'::jsonb) ELSE dispatch_windows END
  WHERE id = _ride;
  RETURN to_jsonb((SELECT r FROM public.rides r WHERE r.id = _ride));
END;
$$;
REVOKE ALL ON FUNCTION public.release_chained_ride(uuid,uuid,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_chained_ride(uuid,uuid,text,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_destination_assignment()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.drivers WHERE user_id = NEW.offer_driver_id AND is_online AND is_approved FOR SHARE;
  IF NOT FOUND OR NEW.offer_driver_id = NEW.rider_id
     OR NEW.offer_driver_id = ANY(NEW.declined)
     OR EXISTS (
       SELECT 1 FROM public.rides WHERE
         (driver_id = NEW.offer_driver_id AND status IN ('accepted','arrived'))
         OR (rider_id = NEW.offer_driver_id AND status IN ('searching','accepted','arrived','in_progress','queued'))
     ) THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.rides WHERE driver_id = NEW.offer_driver_id AND status = 'in_progress')
     AND NOT EXISTS (SELECT 1 FROM public.chained_ride_settings s WHERE s.id = 1 AND s.enabled
       AND (NOT s.test_only OR NEW.offer_driver_id = ANY(s.allowed_driver_ids))) THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.rides WHERE driver_id = NEW.offer_driver_id AND status = 'queued') THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.driver_destination_modes WHERE user_id = NEW.offer_driver_id
    AND activation_id = NEW.destination_activation_id FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  NEW.offer_expires_at := clock_timestamp() + interval '45 seconds';
  RETURN NEW;
END;
$$;
