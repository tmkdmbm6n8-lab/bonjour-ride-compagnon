CREATE TABLE public.driver_day_stats (
  driver_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  day date NOT NULL,
  earnings numeric NOT NULL DEFAULT 0,
  declines integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (driver_id, day)
);
REVOKE ALL ON public.driver_day_stats FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.driver_day_stats TO service_role;
ALTER TABLE public.driver_day_stats ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.track_driver_day_stats()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'completed' AND NOT NEW.is_test AND NEW.driver_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completed') THEN
    INSERT INTO public.driver_day_stats (driver_id, day, earnings)
    VALUES (
      NEW.driver_id,
      (coalesce(NEW.completed_at, now()) AT TIME ZONE 'Europe/Paris')::date,
      CASE WHEN NEW.fare->>'driverEarnings' ~ '^-?[0-9]+(\.[0-9]+)?$'
           THEN (NEW.fare->>'driverEarnings')::numeric ELSE 0 END
    )
    ON CONFLICT (driver_id, day) DO UPDATE
      SET earnings = public.driver_day_stats.earnings + excluded.earnings, updated_at = now();
  END IF;
  IF TG_OP = 'INSERT' OR NEW.declined IS DISTINCT FROM OLD.declined THEN
    INSERT INTO public.driver_day_stats (driver_id, day, declines)
    SELECT d, (now() AT TIME ZONE 'Europe/Paris')::date, 1
    FROM (SELECT DISTINCT u AS d FROM unnest(NEW.declined) u) x
    WHERE d IS NOT NULL
      AND (TG_OP = 'INSERT' OR NOT (d = ANY (OLD.declined)))
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = d)
    ORDER BY d
    ON CONFLICT (driver_id, day) DO UPDATE
      SET declines = public.driver_day_stats.declines + 1, updated_at = now();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.track_driver_day_stats() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER rides_driver_day_stats
AFTER INSERT OR UPDATE ON public.rides
FOR EACH ROW EXECUTE FUNCTION public.track_driver_day_stats();

INSERT INTO public.driver_day_stats (driver_id, day, earnings, declines)
SELECT driver_id, (now() AT TIME ZONE 'Europe/Paris')::date, sum(earnings), sum(declines)::integer
FROM (
  SELECT r.driver_id,
         CASE WHEN r.fare->>'driverEarnings' ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (r.fare->>'driverEarnings')::numeric ELSE 0 END AS earnings,
         0 AS declines
  FROM public.rides r
  WHERE r.status = 'completed' AND NOT r.is_test AND r.driver_id IS NOT NULL
    AND (r.completed_at AT TIME ZONE 'Europe/Paris')::date = (now() AT TIME ZONE 'Europe/Paris')::date
  UNION ALL
  SELECT d, 0, 1
  FROM public.rides r, LATERAL (SELECT DISTINCT u AS d FROM unnest(r.declined) u) x
  WHERE (r.created_at AT TIME ZONE 'Europe/Paris')::date = (now() AT TIME ZONE 'Europe/Paris')::date
    AND d IS NOT NULL AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = d)
) t
GROUP BY driver_id
ON CONFLICT (driver_id, day) DO UPDATE
  SET earnings = excluded.earnings, declines = excluded.declines, updated_at = now();

CREATE INDEX IF NOT EXISTS rides_active_status_idx ON public.rides (status)
  WHERE status IN ('searching','accepted','arrived','in_progress','queued');
CREATE INDEX IF NOT EXISTS rides_driver_status_idx ON public.rides (driver_id, status);
CREATE INDEX IF NOT EXISTS rides_rider_status_idx ON public.rides (rider_id, status);
CREATE INDEX IF NOT EXISTS rides_offer_driver_searching_idx ON public.rides (offer_driver_id) WHERE status = 'searching';
CREATE INDEX IF NOT EXISTS rides_created_at_idx ON public.rides (created_at);
CREATE INDEX IF NOT EXISTS rides_completed_at_idx ON public.rides (completed_at);
CREATE INDEX IF NOT EXISTS drivers_online_approved_idx ON public.drivers (is_online, is_approved);
CREATE INDEX IF NOT EXISTS rides_dispatch_offers_gin_idx ON public.rides USING gin ((dispatch_windows->'offers')) WHERE status = 'searching';

CREATE OR REPLACE FUNCTION public.dispatch_pool_snapshot()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH t AS (SELECT (now() AT TIME ZONE 'Europe/Paris')::date AS day)
  SELECT jsonb_build_object(
    'drivers', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', dr.id, 'user_id', dr.user_id, 'is_online', dr.is_online, 'is_approved', dr.is_approved,
        'is_priority', dr.is_priority, 'location', dr.location, 'vehicle', dr.vehicle,
        'vehicle_class', dr.vehicle_class, 'accepts_classes', dr.accepts_classes, 'trip_prefs', dr.trip_prefs,
        'cash_debt_exempt', dr.cash_debt_exempt, 'documents_override', dr.documents_override, 'updated_at', dr.updated_at,
        'load_test', EXISTS (SELECT 1 FROM public.load_test_accounts l WHERE l.user_id = dr.user_id),
        'earned_today', coalesce(s.earnings, 0),
        'declines_today', coalesce(s.declines, 0),
        'online_seconds_today', coalesce(dr.stats #> ARRAY['onlineTime','days', t.day::text], '0'::jsonb),
        'destination_mode', CASE WHEN m.activation_id IS NOT NULL
          THEN jsonb_build_object('activation_id', m.activation_id, 'target', m.target) END
      ))
      FROM public.drivers dr
      LEFT JOIN public.driver_day_stats s ON s.driver_id = dr.user_id AND s.day = t.day
      LEFT JOIN public.driver_destination_modes m ON m.user_id = dr.user_id
      WHERE dr.is_online = true AND dr.is_approved = true
    ), '[]'::jsonb),
    'active', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'driver_id', r.driver_id, 'rider_id', r.rider_id, 'status', r.status,
        'dropoff', r.dropoff, 'live_route', r.live_route, 'is_test', r.is_test))
      FROM public.rides r
      WHERE r.status IN ('searching','accepted','arrived','in_progress','queued')
    ), '[]'::jsonb),
    'held', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'offer_driver_id', r.offer_driver_id, 'offer_expires_at', r.offer_expires_at,
        'dispatch_phase', r.dispatch_phase, 'dispatch_windows', r.dispatch_windows, 'pickup', r.pickup,
        'earn', r.fare->'driverEarnings', 'dur', r.route->'durationSeconds'))
      FROM public.rides r
      WHERE r.status = 'searching' AND r.dispatch_phase IN ('priority','nearest','private','destination')
    ), '[]'::jsonb),
    'chained_settings', (SELECT to_jsonb(c) FROM public.chained_ride_settings c WHERE c.id = 1)
  )
  FROM t
$$;

CREATE OR REPLACE FUNCTION public.driver_ping_context(p_driver uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'driver', (SELECT jsonb_build_object('is_online', d.is_online, 'location', d.location, 'stats', d.stats)
               FROM public.drivers d WHERE d.user_id = p_driver),
    'ongoing', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'rider_id', r.rider_id, 'status', r.status))
      FROM public.rides r
      WHERE r.driver_id = p_driver AND r.status IN ('searching','accepted','arrived','in_progress','queued')
    ), '[]'::jsonb)
  )
$$;

CREATE OR REPLACE FUNCTION public.driver_offer_context(p_driver uuid, p_load_test boolean, p_ride uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'driver', (SELECT to_jsonb(d) FROM public.drivers d WHERE d.user_id = p_driver),
    'passenger_ride', EXISTS (
      SELECT 1 FROM public.rides r
      WHERE r.rider_id = p_driver AND r.status IN ('searching','accepted','arrived','in_progress','queued')),
    'turn_rides', coalesce((
      SELECT jsonb_agg(to_jsonb(x)) FROM (
        SELECT r.* FROM public.rides r
        WHERE r.status = 'searching'
          AND CASE WHEN p_load_test THEN r.load_test = true ELSE r.is_test = false END
          AND p_ride IS NOT NULL AND r.id = p_ride
        UNION ALL
        SELECT r.* FROM public.rides r
        WHERE r.status = 'searching'
          AND CASE WHEN p_load_test THEN r.load_test = true ELSE r.is_test = false END
          AND p_ride IS NULL
          AND ((r.dispatch_windows->'offers') ? p_driver::text OR r.offer_driver_id = p_driver)
        LIMIT 20
      ) x
    ), '[]'::jsonb)
  )
$$;

REVOKE ALL ON FUNCTION public.dispatch_pool_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.driver_ping_context(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.driver_offer_context(uuid, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_pool_snapshot() TO service_role;
GRANT EXECUTE ON FUNCTION public.driver_ping_context(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.driver_offer_context(uuid, boolean, uuid) TO service_role;