ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS dispatch_windows jsonb;
COMMENT ON COLUMN public.rides.dispatch_windows IS 'Versioned individual offer windows. NULL retains legacy dispatch; version 2 requires a verified durable delayed dispatcher before activation.';
CREATE OR REPLACE FUNCTION public.guard_individual_dispatch_acceptance() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE offer jsonb;
BEGIN
  IF OLD.status = 'searching' AND NEW.status = 'accepted' AND COALESCE(OLD.dispatch_windows->>'version','') = '2' AND OLD.dispatch_phase IN ('priority','nearest','broadcast') THEN
    offer := OLD.dispatch_windows->'offers'->NEW.driver_id::text;
    IF NEW.driver_id IS NULL OR offer IS NULL OR NEW.driver_id = ANY(OLD.declined)
       OR (offer->>'issuedAt')::timestamptz > clock_timestamp()
       OR (offer->>'expiresAt')::timestamptz <= clock_timestamp() THEN
      RAISE EXCEPTION 'Cette demande n’est plus disponible';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_individual_dispatch_acceptance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_individual_dispatch_acceptance() TO service_role;
CREATE TRIGGER guard_individual_dispatch_acceptance BEFORE UPDATE ON public.rides FOR EACH ROW EXECUTE FUNCTION public.guard_individual_dispatch_acceptance();