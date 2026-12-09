CREATE TABLE public.ride_approach_anomaly_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ride_id uuid NOT NULL,driver_id uuid NOT NULL,rider_id uuid NOT NULL,reason text NOT NULL,evidence jsonb NOT NULL,detected_at timestamptz NOT NULL);
GRANT ALL ON public.ride_approach_anomaly_history TO service_role;
ALTER TABLE public.ride_approach_anomaly_history ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.reset_reassigned_approach() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
IF NEW.driver_id IS DISTINCT FROM OLD.driver_id THEN
INSERT INTO public.ride_approach_anomaly_history(ride_id,driver_id,rider_id,reason,evidence,detected_at) SELECT ride_id,driver_id,rider_id,reason,evidence,detected_at FROM public.ride_approach_anomalies WHERE ride_id=NEW.id;
DELETE FROM public.ride_approach_anomalies WHERE ride_id=NEW.id;
DELETE FROM public.ride_approach_samples WHERE ride_id=NEW.id;
END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.reset_reassigned_approach() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER reset_reassigned_approach AFTER UPDATE OF driver_id ON public.rides FOR EACH ROW EXECUTE FUNCTION public.reset_reassigned_approach();
CREATE OR REPLACE FUNCTION public.cleanup_closed_fraud_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
DELETE FROM public.driver_ride_facts WHERE driver_id=OLD.id;
DELETE FROM public.driver_fraud_cases WHERE driver_id=OLD.id;
DELETE FROM public.driver_fraud_lifetime_totals WHERE driver_id=OLD.id;
RETURN OLD; END $$;
REVOKE ALL ON FUNCTION public.cleanup_closed_fraud_profile() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER cleanup_closed_fraud_profile BEFORE DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.cleanup_closed_fraud_profile();
CREATE OR REPLACE FUNCTION public.purge_cancellation_history() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
DELETE FROM public.ride_approach_anomaly_history WHERE detected_at<now()-interval '3 years';
DELETE FROM public.ride_compensation_funding WHERE created_at<now()-interval '10 years';
END $$;
REVOKE ALL ON FUNCTION public.purge_cancellation_history() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.purge_cancellation_history() TO service_role;