CREATE TABLE public.lucky_wheel_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  daily_budget numeric NOT NULL DEFAULT 50,
  monthly_budget numeric NOT NULL DEFAULT 500,
  max_fare numeric NOT NULL DEFAULT 30,
  block_hours integer NOT NULL DEFAULT 24,
  after_win_mode text NOT NULL DEFAULT 'cooldown' CHECK (after_win_mode IN ('immediate','cooldown','never')),
  after_win_hours integer NOT NULL DEFAULT 168,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.lucky_wheel_settings TO service_role;
ALTER TABLE public.lucky_wheel_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.lucky_wheel_settings (id) VALUES (1);

CREATE TABLE public.lucky_wheel_spins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  device_id text,
  vehicle_type text NOT NULL,
  pickup jsonb NOT NULL,
  dropoff jsonb NOT NULL,
  fare_total numeric NOT NULL,
  driver_cost numeric NOT NULL DEFAULT 0,
  segments integer NOT NULL CHECK (segments >= 1),
  winning_index integer NOT NULL,
  landed_index integer NOT NULL,
  won boolean NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','booked')),
  ride_id uuid,
  next_available_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lucky_wheel_spins_user_idx ON public.lucky_wheel_spins (user_id, created_at DESC);
CREATE INDEX lucky_wheel_spins_device_idx ON public.lucky_wheel_spins (device_id, created_at DESC);
CREATE INDEX lucky_wheel_spins_ride_idx ON public.lucky_wheel_spins (ride_id);
CREATE INDEX lucky_wheel_spins_created_idx ON public.lucky_wheel_spins (created_at DESC);
CREATE UNIQUE INDEX lucky_wheel_spins_one_ride ON public.lucky_wheel_spins (ride_id) WHERE ride_id IS NOT NULL;
GRANT ALL ON public.lucky_wheel_spins TO service_role;
ALTER TABLE public.lucky_wheel_spins ENABLE ROW LEVEL SECURITY;

-- Atomic draw: one per user at a time (advisory lock + compare on the latest spin) and budget re-checked inside the lock.
CREATE OR REPLACE FUNCTION public.lucky_wheel_insert(
  _user uuid, _expected_last uuid, _device text, _vehicle text, _pickup jsonb, _dropoff jsonb,
  _fare numeric, _driver_cost numeric, _segments int, _winning int, _landed int, _next timestamptz,
  _day_start timestamptz, _month_start timestamptz)
RETURNS public.lucky_wheel_spins LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.lucky_wheel_settings; last_id uuid; spent_day numeric; spent_month numeric; row public.lucky_wheel_spins;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('lucky_wheel:' || _user::text));
  PERFORM pg_advisory_xact_lock(hashtext('lucky_wheel_budget'));
  SELECT * INTO s FROM lucky_wheel_settings WHERE id = 1;
  IF NOT coalesce(s.enabled, false) THEN RAISE EXCEPTION 'Roue indisponible'; END IF;
  SELECT id INTO last_id FROM lucky_wheel_spins WHERE user_id = _user ORDER BY created_at DESC LIMIT 1;
  IF last_id IS DISTINCT FROM _expected_last THEN RAISE EXCEPTION 'Tirage déjà effectué'; END IF;
  -- Budget counts every win not lost to a cancelled/abandoned ride.
  SELECT coalesce(sum(w.driver_cost) FILTER (WHERE w.created_at >= _day_start), 0), coalesce(sum(w.driver_cost), 0)
    INTO spent_day, spent_month
    FROM lucky_wheel_spins w LEFT JOIN rides r ON r.id = w.ride_id
    WHERE w.won AND w.created_at >= _month_start
      AND NOT (r.status IS NOT NULL AND r.status IN ('cancelled','no_drivers'))
      AND NOT (w.ride_id IS NULL AND w.next_available_at < now());
  IF spent_day + _driver_cost > s.daily_budget OR spent_month + _driver_cost > s.monthly_budget THEN
    RAISE EXCEPTION 'Budget de la roue atteint';
  END IF;
  INSERT INTO lucky_wheel_spins (user_id, device_id, vehicle_type, pickup, dropoff, fare_total, driver_cost, segments, winning_index, landed_index, won, next_available_at)
  VALUES (_user, _device, _vehicle, _pickup, _dropoff, _fare, _driver_cost, _segments, _winning, _landed, _landed = _winning, _next)
  RETURNING * INTO row;
  RETURN row;
END $$;
REVOKE ALL ON FUNCTION public.lucky_wheel_insert(uuid, uuid, text, text, jsonb, jsonb, numeric, numeric, int, int, int, timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lucky_wheel_insert(uuid, uuid, text, text, jsonb, jsonb, numeric, numeric, int, int, int, timestamptz, timestamptz, timestamptz) TO service_role;

-- Free rides: rider is not debited; driver keeps his usual pay, funded by StrasDrive.
CREATE OR REPLACE FUNCTION public.settle_ride(_id uuid, _actor uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE r public.rides; total numeric; earn numeric; BEGIN
SELECT * INTO r FROM rides WHERE id=_id FOR UPDATE;
IF r.driver_id IS DISTINCT FROM _actor OR r.status<>'in_progress' THEN RAISE EXCEPTION 'Course non autorisée'; END IF;
total := (r.fare->>'total')::numeric; earn := (r.fare->>'driverEarnings')::numeric;
IF r.payment->>'free' = 'lucky_wheel' THEN
  PERFORM wallet_entry(r.driver_id,earn,'ride_earning',r.id);
  UPDATE lucky_wheel_spins SET driver_cost = earn WHERE ride_id = r.id;
ELSIF coalesce(r.payment->>'method','wallet')='cash' THEN
  IF earn-total<>0 THEN PERFORM wallet_entry(r.driver_id,earn-total,'cash_commission',r.id); END IF;
ELSE
  PERFORM wallet_entry(r.rider_id,-total,'ride_payment',r.id);
  PERFORM wallet_entry(r.driver_id,earn,'ride_earning',r.id);
END IF;
UPDATE rides SET status='completed',completed_at=now() WHERE id=r.id;
UPDATE drivers SET stats=jsonb_set(jsonb_set(stats,'{totalTrips}',to_jsonb(coalesce((stats->>'totalTrips')::int,0)+1)),'{totalEarnings}',to_jsonb(coalesce((stats->>'totalEarnings')::numeric,0)+earn)) WHERE user_id=r.driver_id;
RETURN jsonb_build_object('ok',true); END $function$;