CREATE OR REPLACE FUNCTION public.individual_dispatch_offer_open(_windows jsonb, _driver uuid, _declined uuid[], _now timestamptz) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT COALESCE(_driver IS NOT NULL AND NOT (_driver = ANY(COALESCE(_declined, '{}'::uuid[])))
 AND (_windows->'offers'->_driver::text->>'issuedAt')::timestamptz <= _now
 AND (_windows->'offers'->_driver::text->>'expiresAt')::timestamptz > _now, false);
$$;
REVOKE ALL ON FUNCTION public.individual_dispatch_offer_open(jsonb,uuid,uuid[],timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.individual_dispatch_offer_open(jsonb,uuid,uuid[],timestamptz) TO service_role;
CREATE OR REPLACE FUNCTION public.guard_individual_dispatch_acceptance() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF OLD.status = 'searching' AND NEW.status = 'accepted' AND COALESCE(OLD.dispatch_windows->>'version','') = '2' AND OLD.dispatch_phase IN ('priority','nearest','broadcast') THEN
   IF NOT public.individual_dispatch_offer_open(OLD.dispatch_windows, NEW.driver_id, OLD.declined, clock_timestamp()) THEN
     RAISE EXCEPTION 'Cette demande n’est plus disponible';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;