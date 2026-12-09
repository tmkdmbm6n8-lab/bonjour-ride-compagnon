CREATE OR REPLACE FUNCTION public.attach_compensation_on_booking() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.rider_compensations; original bigint; discount bigint; booking uuid;
BEGIN
IF NOT (NEW.fare ? 'compensation') THEN RETURN NEW; END IF;
SELECT * INTO c FROM public.rider_compensations WHERE id=(NEW.fare->'compensation'->>'id')::uuid FOR UPDATE;
booking:=(NEW.fare->'compensation'->>'bookingId')::uuid;
IF NOT FOUND OR c.rider_id IS DISTINCT FROM NEW.rider_id OR c.status='used' OR (c.status='reserved' AND c.reserved_booking_id IS DISTINCT FROM booking) THEN RAISE EXCEPTION 'Compensation indisponible'; END IF;
original:=round((NEW.fare->'compensation'->>'originalTotal')::numeric*100); discount:=round(original*0.10);
IF original IS NULL OR original<0 OR original-discount IS DISTINCT FROM round((NEW.fare->>'total')::numeric*100)::bigint OR (NEW.fare->'compensation'->>'excludedDriverId')::uuid IS DISTINCT FROM c.excluded_driver_id THEN RAISE EXCEPTION 'Tarif de compensation invalide'; END IF;
NEW.compensation_id:=c.id;
UPDATE public.rider_compensations SET status='used',used_ride_id=NEW.id,used_at=clock_timestamp() WHERE id=c.id;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.attach_compensation_on_booking() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER attach_compensation_on_booking BEFORE INSERT ON public.rides FOR EACH ROW EXECUTE FUNCTION public.attach_compensation_on_booking();
CREATE OR REPLACE FUNCTION public.clear_closed_approach_samples() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
IF NEW.status<>'accepted' THEN DELETE FROM public.ride_approach_samples WHERE ride_id=NEW.id; END IF;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.clear_closed_approach_samples() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER clear_closed_approach_samples AFTER UPDATE OF status ON public.rides FOR EACH ROW EXECUTE FUNCTION public.clear_closed_approach_samples();
CREATE OR REPLACE FUNCTION public.clear_cancelled_chained_offer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
IF NEW.status='cancelled' AND OLD.status='queued' THEN UPDATE public.chained_ride_offers SET released_at=clock_timestamp(),release_reason='rider_cancelled',updated_at=clock_timestamp() WHERE ride_id=NEW.id AND reserved_at IS NOT NULL AND released_at IS NULL; END IF;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.clear_cancelled_chained_offer() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER clear_cancelled_chained_offer AFTER UPDATE OF status ON public.rides FOR EACH ROW EXECUTE FUNCTION public.clear_cancelled_chained_offer();
CREATE OR REPLACE FUNCTION public.reconcile_prepaid_cancellation_credit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE amount bigint; balance numeric;
BEGIN
IF NEW.status='succeeded' AND OLD.status<>'succeeded' AND NEW.payment_snapshot ? 'stripeSessionId' THEN
amount:=(NEW.provider_result->>'prepaidCreditCents')::bigint;
IF amount IS NULL OR amount<0 OR NOT EXISTS(SELECT 1 FROM public.wallet_transactions WHERE user_id=NEW.rider_id AND provider_id=NEW.payment_snapshot->>'stripeSessionId' AND amount=amount::numeric/100) THEN RAISE EXCEPTION 'Crédit prépayé non réconcilié'; END IF;
SELECT p.balance INTO balance FROM public.profiles p WHERE id=NEW.rider_id FOR UPDATE;
IF balance<amount::numeric/100 THEN RAISE EXCEPTION 'Fonds prépayés déjà utilisés ; examen requis'; END IF;
PERFORM public.wallet_entry(NEW.rider_id,-amount::numeric/100,'prepaid_cancellation_release',NEW.ride_id,'prepaid-cancellation:'||NEW.id);
END IF;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.reconcile_prepaid_cancellation_credit() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER reconcile_prepaid_cancellation_credit BEFORE UPDATE OF status ON public.cancellation_operations FOR EACH ROW EXECUTE FUNCTION public.reconcile_prepaid_cancellation_credit();
CREATE OR REPLACE FUNCTION public.fraud_driver_summary(_driver uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
SELECT jsonb_build_object('total',count(DISTINCT ride_id),'card',count(DISTINCT ride_id) FILTER(WHERE payment_method='card'),'cash',count(DISTINCT ride_id) FILTER(WHERE payment_method='cash'),'cashArrived',count(DISTINCT ride_id) FILTER(WHERE payment_method='cash' AND arrived_at IS NOT NULL),'cashCancelled',count(DISTINCT ride_id) FILTER(WHERE payment_method='cash' AND arrived_at IS NOT NULL AND cancelled_at IS NOT NULL),'beforeArrival',count(*) FILTER(WHERE cancelled_at IS NOT NULL AND arrived_at IS NULL),'afterArrival',count(*) FILTER(WHERE cancelled_at IS NOT NULL AND arrived_at IS NOT NULL),'byDriver',count(*) FILTER(WHERE cancelled_at IS NOT NULL AND cancellation_actor='driver'),'byRider',count(*) FILTER(WHERE cancelled_at IS NOT NULL AND cancellation_actor='rider')) FROM public.driver_ride_facts WHERE driver_id=_driver;
$$;
REVOKE ALL ON FUNCTION public.fraud_driver_summary(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fraud_driver_summary(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.refresh_cash_fraud_warning() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE summary jsonb; c public.driver_fraud_cases;
BEGIN
IF NOT EXISTS(SELECT 1 FROM public.cancellation_settings WHERE id=1 AND cash_monitor_enabled) THEN RETURN NEW; END IF;
summary:=public.fraud_driver_summary(NEW.driver_id);
IF (summary->>'total')::bigint>=100 AND (summary->>'cashArrived')::bigint>0 AND (summary->>'cashCancelled')::bigint*100>(summary->>'cashArrived')::bigint*10 THEN
INSERT INTO public.driver_fraud_cases(driver_id) VALUES(NEW.driver_id) ON CONFLICT DO NOTHING;
SELECT * INTO c FROM public.driver_fraud_cases WHERE driver_id=NEW.driver_id FOR UPDATE;
IF c.cash_warned_at IS NULL THEN
UPDATE public.driver_fraud_cases SET cash_warned_at=clock_timestamp(),status=CASE WHEN status='silent' THEN 'warned' ELSE status END WHERE driver_id=NEW.driver_id;
INSERT INTO public.cancellation_notifications(event_key,user_id,kind) VALUES('cash-warning:'||NEW.driver_id,NEW.driver_id,'cash_warning') ON CONFLICT DO NOTHING;
END IF;
END IF;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.refresh_cash_fraud_warning() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER refresh_cash_fraud_warning AFTER INSERT OR UPDATE ON public.driver_ride_facts FOR EACH ROW EXECUTE FUNCTION public.refresh_cash_fraud_warning();