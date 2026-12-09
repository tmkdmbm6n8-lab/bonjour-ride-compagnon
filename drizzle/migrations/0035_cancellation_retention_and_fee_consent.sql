CREATE TABLE public.driver_fraud_lifetime_totals(driver_id uuid PRIMARY KEY,total bigint NOT NULL DEFAULT 0,card bigint NOT NULL DEFAULT 0,cash bigint NOT NULL DEFAULT 0,cash_arrived bigint NOT NULL DEFAULT 0,cash_cancelled bigint NOT NULL DEFAULT 0,before_arrival bigint NOT NULL DEFAULT 0,after_arrival bigint NOT NULL DEFAULT 0,by_driver bigint NOT NULL DEFAULT 0,by_rider bigint NOT NULL DEFAULT 0);
GRANT ALL ON public.driver_fraud_lifetime_totals TO service_role;
ALTER TABLE public.driver_fraud_lifetime_totals ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.fraud_driver_summary(_driver uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
WITH current AS (SELECT count(DISTINCT ride_id) total,count(DISTINCT ride_id) FILTER(WHERE payment_method='card') card,count(DISTINCT ride_id) FILTER(WHERE payment_method='cash') cash,count(DISTINCT ride_id) FILTER(WHERE payment_method='cash' AND arrived_at IS NOT NULL) cash_arrived,count(DISTINCT ride_id) FILTER(WHERE payment_method='cash' AND arrived_at IS NOT NULL AND cancelled_at IS NOT NULL) cash_cancelled,count(*) FILTER(WHERE cancelled_at IS NOT NULL AND arrived_at IS NULL) before_arrival,count(*) FILTER(WHERE cancelled_at IS NOT NULL AND arrived_at IS NOT NULL) after_arrival,count(*) FILTER(WHERE cancelled_at IS NOT NULL AND cancellation_actor='driver') by_driver,count(*) FILTER(WHERE cancelled_at IS NOT NULL AND cancellation_actor='rider') by_rider FROM public.driver_ride_facts WHERE driver_id=_driver)
SELECT jsonb_build_object('total',c.total+coalesce(t.total,0),'card',c.card+coalesce(t.card,0),'cash',c.cash+coalesce(t.cash,0),'cashArrived',c.cash_arrived+coalesce(t.cash_arrived,0),'cashCancelled',c.cash_cancelled+coalesce(t.cash_cancelled,0),'beforeArrival',c.before_arrival+coalesce(t.before_arrival,0),'afterArrival',c.after_arrival+coalesce(t.after_arrival,0),'byDriver',c.by_driver+coalesce(t.by_driver,0),'byRider',c.by_rider+coalesce(t.by_rider,0)) FROM current c LEFT JOIN public.driver_fraud_lifetime_totals t ON t.driver_id=_driver;
$$;
REVOKE ALL ON FUNCTION public.fraud_driver_summary(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fraud_driver_summary(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.purge_cancellation_data() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
DELETE FROM public.ride_approach_samples WHERE updated_at<now()-interval '10 minutes';
DELETE FROM public.ride_approach_anomalies WHERE detected_at<now()-interval '3 years';
INSERT INTO public.driver_fraud_lifetime_totals(driver_id,total,card,cash,cash_arrived,cash_cancelled,before_arrival,after_arrival,by_driver,by_rider)
SELECT driver_id,count(DISTINCT ride_id),count(DISTINCT ride_id) FILTER(WHERE payment_method='card'),count(DISTINCT ride_id) FILTER(WHERE payment_method='cash'),count(DISTINCT ride_id) FILTER(WHERE payment_method='cash' AND arrived_at IS NOT NULL),count(DISTINCT ride_id) FILTER(WHERE payment_method='cash' AND arrived_at IS NOT NULL AND cancelled_at IS NOT NULL),count(*) FILTER(WHERE cancelled_at IS NOT NULL AND arrived_at IS NULL),count(*) FILTER(WHERE cancelled_at IS NOT NULL AND arrived_at IS NOT NULL),count(*) FILTER(WHERE cancelled_at IS NOT NULL AND cancellation_actor='driver'),count(*) FILTER(WHERE cancelled_at IS NOT NULL AND cancellation_actor='rider') FROM public.driver_ride_facts WHERE accepted_at<now()-interval '3 years' GROUP BY driver_id
ON CONFLICT(driver_id) DO UPDATE SET total=driver_fraud_lifetime_totals.total+excluded.total,card=driver_fraud_lifetime_totals.card+excluded.card,cash=driver_fraud_lifetime_totals.cash+excluded.cash,cash_arrived=driver_fraud_lifetime_totals.cash_arrived+excluded.cash_arrived,cash_cancelled=driver_fraud_lifetime_totals.cash_cancelled+excluded.cash_cancelled,before_arrival=driver_fraud_lifetime_totals.before_arrival+excluded.before_arrival,after_arrival=driver_fraud_lifetime_totals.after_arrival+excluded.after_arrival,by_driver=driver_fraud_lifetime_totals.by_driver+excluded.by_driver,by_rider=driver_fraud_lifetime_totals.by_rider+excluded.by_rider;
DELETE FROM public.driver_ride_facts WHERE accepted_at<now()-interval '3 years';
DELETE FROM public.driver_fraud_decisions WHERE created_at<now()-interval '3 years';
UPDATE public.driver_fraud_cases SET cash_watch_days=(SELECT coalesce(jsonb_agg(day),'[]') FROM jsonb_array_elements_text(cash_watch_days) day WHERE day::date>current_date-interval '3 years');
DELETE FROM public.cancellation_notifications WHERE sent_at<now()-interval '90 days';
DELETE FROM public.rider_compensations WHERE created_at<now()-interval '10 years' AND status<>'reserved';
DELETE FROM public.cancellation_operations WHERE completed_at<now()-interval '10 years' AND status='succeeded';
DELETE FROM public.driver_fraud_lifetime_totals t WHERE NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=t.driver_id);
DELETE FROM public.driver_fraud_cases c WHERE NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=c.driver_id);
END $$;
REVOKE ALL ON FUNCTION public.purge_cancellation_data() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.purge_cancellation_data() TO service_role;
CREATE OR REPLACE FUNCTION public.prepare_confirmed_ride_cancellation(_ride uuid,_actor uuid,_reason text,_environment text,_expected bigint) RETURNS public.cancellation_operations LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.cancellation_operations;
BEGIN
o:=public.prepare_ride_cancellation(_ride,_actor,_reason,_environment);
IF o.actor='rider' AND o.amount_cents>0 AND _expected IS NULL THEN RAISE EXCEPTION 'Confirmation du montant nécessaire'; END IF;
IF _expected IS NOT NULL AND o.amount_cents<>_expected THEN RAISE EXCEPTION 'Les frais ont changé. Confirmez le nouveau montant avant d’annuler.'; END IF;
RETURN o; END $$;
REVOKE ALL ON FUNCTION public.prepare_confirmed_ride_cancellation(uuid,uuid,text,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_confirmed_ride_cancellation(uuid,uuid,text,text,bigint) TO service_role;