ALTER TABLE public.lucky_wheel_settings ADD COLUMN IF NOT EXISTS test_force_win boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS test_reset_at timestamptz;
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
  SELECT id INTO last_id FROM lucky_wheel_spins WHERE user_id = _user AND (s.test_reset_at IS NULL OR created_at > s.test_reset_at) ORDER BY created_at DESC LIMIT 1;
  IF last_id IS DISTINCT FROM _expected_last THEN RAISE EXCEPTION 'Tirage déjà effectué'; END IF;
  IF s.test_force_win AND _landed <> _winning THEN RAISE EXCEPTION 'Mode test modifié, réessayez'; END IF;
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

