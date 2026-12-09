CREATE TABLE public.cancellation_settings (id smallint PRIMARY KEY DEFAULT 1 CHECK(id=1), finance_enabled boolean NOT NULL DEFAULT false, approach_enabled boolean NOT NULL DEFAULT false, compensation_enabled boolean NOT NULL DEFAULT false, commission_monitor_enabled boolean NOT NULL DEFAULT false, cash_monitor_enabled boolean NOT NULL DEFAULT false, live_authorized boolean NOT NULL DEFAULT false, deviation_thresholds jsonb, updated_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.cancellation_settings TO service_role;
ALTER TABLE public.cancellation_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.cancellation_settings(id) VALUES(1);
CREATE TABLE public.driver_ride_facts (ride_id uuid NOT NULL, driver_id uuid NOT NULL REFERENCES public.profiles(id), accepted_at timestamptz NOT NULL, arrived_at timestamptz, payment_method text NOT NULL, final_status text NOT NULL, cancelled_at timestamptz, cancellation_actor text, cancellation_reason text, potential_commission_cents bigint NOT NULL DEFAULT 0, received_commission_cents bigint NOT NULL DEFAULT 0, PRIMARY KEY(ride_id,driver_id,accepted_at));
GRANT ALL ON public.driver_ride_facts TO service_role;
ALTER TABLE public.driver_ride_facts ENABLE ROW LEVEL SECURITY;
CREATE INDEX driver_ride_facts_driver_time ON public.driver_ride_facts(driver_id,accepted_at);
CREATE INDEX driver_ride_facts_cash_cancel ON public.driver_ride_facts(driver_id,cancelled_at) WHERE payment_method='cash' AND arrived_at IS NOT NULL;
CREATE TABLE public.ride_approach_anomalies (ride_id uuid PRIMARY KEY, driver_id uuid NOT NULL, rider_id uuid NOT NULL, reason text NOT NULL, evidence jsonb NOT NULL, detected_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.ride_approach_anomalies TO service_role;
ALTER TABLE public.ride_approach_anomalies ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ride_approach_samples (ride_id uuid PRIMARY KEY, driver_id uuid NOT NULL, samples jsonb NOT NULL DEFAULT '[]', updated_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.ride_approach_samples TO service_role;
ALTER TABLE public.ride_approach_samples ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cancellation_operations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ride_id uuid NOT NULL UNIQUE, rider_id uuid NOT NULL, driver_id uuid, actor text NOT NULL, reason text NOT NULL, environment text NOT NULL CHECK(environment IN ('sandbox','live')), payment_method text NOT NULL, payment_snapshot jsonb NOT NULL, fare_snapshot jsonb NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents>=0), driver_cents bigint NOT NULL CHECK(driver_cents>=0), commission_cents bigint NOT NULL CHECK(commission_cents>=0), platform_cost_cents bigint NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'prepared' CHECK(status IN ('prepared','processing','succeeded','failed')), lease_token uuid, lease_until timestamptz, provider_result jsonb, attempts integer NOT NULL DEFAULT 0, failure text, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz);
GRANT ALL ON public.cancellation_operations TO service_role;
ALTER TABLE public.cancellation_operations ENABLE ROW LEVEL SECURITY;
CREATE INDEX cancellation_operations_pending ON public.cancellation_operations(status,lease_until,created_at);
CREATE TABLE public.rider_compensations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), rider_id uuid NOT NULL, source_ride_id uuid NOT NULL UNIQUE, excluded_driver_id uuid NOT NULL, rate numeric NOT NULL DEFAULT 0.10 CHECK(rate=0.10), status text NOT NULL DEFAULT 'available' CHECK(status IN ('available','reserved','used')), reserved_booking_id uuid, used_ride_id uuid UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), used_at timestamptz);
GRANT ALL ON public.rider_compensations TO service_role;
ALTER TABLE public.rider_compensations ENABLE ROW LEVEL SECURITY;
CREATE INDEX rider_compensations_available ON public.rider_compensations(rider_id,created_at) WHERE status='available';
CREATE TABLE public.driver_fraud_cases (driver_id uuid PRIMARY KEY REFERENCES public.profiles(id), commission_before_cents bigint NOT NULL DEFAULT 0, commission_after_cents bigint NOT NULL DEFAULT 0, commission_total_cents bigint NOT NULL DEFAULT 0, commission_warned_at timestamptz, referred_at timestamptz, cash_warned_at timestamptz, cash_watch_days jsonb NOT NULL DEFAULT '[]', status text NOT NULL DEFAULT 'silent' CHECK(status IN ('silent','warned','review','reviewing','dismissed','temporary_suspension','permanent_suspension')), updated_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.driver_fraud_cases TO service_role;
ALTER TABLE public.driver_fraud_cases ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.driver_fraud_decisions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), driver_id uuid NOT NULL, admin_id uuid NOT NULL, action text NOT NULL, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.driver_fraud_decisions TO service_role;
ALTER TABLE public.driver_fraud_decisions ENABLE ROW LEVEL SECURITY;
CREATE INDEX driver_fraud_decisions_driver ON public.driver_fraud_decisions(driver_id,created_at);
CREATE TABLE public.cancellation_notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_key text NOT NULL UNIQUE, user_id uuid NOT NULL, kind text NOT NULL, ride_id uuid, payload jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent')), lease_token uuid, lease_until timestamptz, attempts integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz);
GRANT ALL ON public.cancellation_notifications TO service_role;
ALTER TABLE public.cancellation_notifications ENABLE ROW LEVEL SECURITY;
CREATE INDEX cancellation_notifications_pending ON public.cancellation_notifications(status,created_at);
ALTER TABLE public.rides ADD COLUMN compensation_id uuid;
ALTER TABLE public.rides ADD COLUMN cancellation_v2 jsonb;
CREATE OR REPLACE FUNCTION public.record_cancellation_fact() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d uuid; a timestamptz; f jsonb; pm text; ar timestamptz; actor text; cancelled timestamptz; c public.driver_fraud_cases; s public.cancellation_settings; total_count bigint; cash_count bigint; cash_cancel bigint; day_count bigint; day_key text; potential bigint;
BEGIN
IF NEW.is_test THEN RETURN NEW; END IF;
d:=NEW.driver_id; a:=NEW.accepted_at; f:=NEW.fare; pm:=coalesce(NEW.payment->>'method','wallet'); ar:=NEW.arrived_at;
IF TG_OP='UPDATE' AND OLD.driver_id IS NOT NULL AND (NEW.status='cancelled' OR (NEW.status='searching' AND OLD.status IN ('accepted','arrived'))) THEN
 d:=OLD.driver_id; a:=OLD.accepted_at; f:=OLD.fare; pm:=coalesce(OLD.payment->>'method','wallet'); ar:=OLD.arrived_at; cancelled:=clock_timestamp();
 actor:=coalesce(NEW.cancellation_v2->>'actor',CASE WHEN NEW.status='searching' THEN 'driver' ELSE 'rider' END);
END IF;
IF d IS NULL OR a IS NULL THEN RETURN NEW; END IF;
potential:=greatest(0,round(coalesce((f->>'total')::numeric,0)*coalesce((f->>'platformCommission')::numeric,10)))::bigint;
INSERT INTO public.driver_ride_facts(ride_id,driver_id,accepted_at,arrived_at,payment_method,final_status,cancelled_at,cancellation_actor,cancellation_reason,potential_commission_cents)
VALUES(NEW.id,d,a,ar,pm,CASE WHEN cancelled IS NULL THEN NEW.status ELSE 'cancelled' END,cancelled,actor,coalesce(NEW.cancellation_v2->>'reason',NEW.fare->>'cancellationReason'),potential)
ON CONFLICT(ride_id,driver_id,accepted_at) DO UPDATE SET arrived_at=coalesce(driver_ride_facts.arrived_at,excluded.arrived_at),final_status=excluded.final_status,cancelled_at=coalesce(driver_ride_facts.cancelled_at,excluded.cancelled_at),cancellation_actor=coalesce(driver_ride_facts.cancellation_actor,excluded.cancellation_actor),cancellation_reason=coalesce(driver_ride_facts.cancellation_reason,excluded.cancellation_reason);
IF cancelled IS NULL OR (TG_OP='UPDATE' AND OLD.status='cancelled') THEN RETURN NEW; END IF;
SELECT * INTO s FROM public.cancellation_settings WHERE id=1;
IF NOT s.commission_monitor_enabled AND NOT s.cash_monitor_enabled THEN RETURN NEW; END IF;
INSERT INTO public.driver_fraud_cases(driver_id) VALUES(d) ON CONFLICT DO NOTHING;
SELECT * INTO c FROM public.driver_fraud_cases WHERE driver_id=d FOR UPDATE;
IF s.commission_monitor_enabled AND actor='rider' AND ar IS NOT NULL AND potential>=500 THEN
 c.commission_total_cents:=c.commission_total_cents+potential;
 IF c.commission_warned_at IS NULL THEN
 c.commission_before_cents:=c.commission_before_cents+potential;
 IF c.commission_before_cents>=5000 THEN
 c.commission_warned_at:=clock_timestamp(); c.status:='warned';
 INSERT INTO public.cancellation_notifications(event_key,user_id,kind) VALUES('commission-warning:'||d,d,'commission_warning') ON CONFLICT DO NOTHING;
 END IF;
 ELSE
 c.commission_after_cents:=c.commission_after_cents+potential;
 IF c.commission_after_cents>=5000 AND c.referred_at IS NULL THEN c.referred_at:=clock_timestamp(); c.status:='review'; END IF;
 END IF;
END IF;
IF s.cash_monitor_enabled THEN
 SELECT count(DISTINCT ride_id),count(DISTINCT ride_id) FILTER(WHERE payment_method='cash' AND arrived_at IS NOT NULL),count(DISTINCT ride_id) FILTER(WHERE payment_method='cash' AND arrived_at IS NOT NULL AND cancelled_at IS NOT NULL) INTO total_count,cash_count,cash_cancel FROM public.driver_ride_facts WHERE driver_id=d;
 day_key:=(cancelled AT TIME ZONE 'Europe/Paris')::date::text;
 SELECT count(DISTINCT ride_id) INTO day_count FROM public.driver_ride_facts WHERE driver_id=d AND payment_method='cash' AND arrived_at IS NOT NULL AND (cancelled_at AT TIME ZONE 'Europe/Paris')::date=day_key::date;
 IF day_count>=4 AND NOT c.cash_watch_days @> jsonb_build_array(day_key) THEN c.cash_watch_days:=c.cash_watch_days||jsonb_build_array(day_key); END IF;
 IF total_count>=100 AND cash_count>0 AND cash_cancel*100>cash_count*10 AND c.cash_warned_at IS NULL THEN
 c.cash_warned_at:=clock_timestamp(); IF c.status='silent' THEN c.status:='warned'; END IF;
 INSERT INTO public.cancellation_notifications(event_key,user_id,kind) VALUES('cash-warning:'||d,d,'cash_warning') ON CONFLICT DO NOTHING;
 END IF;
END IF;
UPDATE public.driver_fraud_cases SET commission_before_cents=c.commission_before_cents,commission_after_cents=c.commission_after_cents,commission_total_cents=c.commission_total_cents,commission_warned_at=c.commission_warned_at,referred_at=c.referred_at,cash_warned_at=c.cash_warned_at,cash_watch_days=c.cash_watch_days,status=c.status,updated_at=clock_timestamp() WHERE driver_id=d;
RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.record_cancellation_fact() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER record_cancellation_fact AFTER INSERT OR UPDATE OF status,accepted_at,arrived_at ON public.rides FOR EACH ROW EXECUTE FUNCTION public.record_cancellation_fact();
INSERT INTO public.driver_ride_facts(ride_id,driver_id,accepted_at,arrived_at,payment_method,final_status,cancelled_at,cancellation_actor,potential_commission_cents)
SELECT id,driver_id,accepted_at,arrived_at,coalesce(payment->>'method','wallet'),status,CASE WHEN status='cancelled' THEN coalesce(completed_at,created_at) END,CASE WHEN status='cancelled' THEN 'unknown' END,greatest(0,round(coalesce((fare->>'total')::numeric,0)*coalesce((fare->>'platformCommission')::numeric,10))) FROM public.rides WHERE NOT is_test AND driver_id IS NOT NULL AND accepted_at IS NOT NULL ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION public.guard_compensation_driver() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
IF NEW.driver_id IS NOT NULL AND NEW.compensation_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.rider_compensations WHERE id=NEW.compensation_id AND excluded_driver_id=NEW.driver_id) THEN RAISE EXCEPTION 'Chauffeur exclu de cette compensation'; END IF;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_compensation_driver() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_compensation_driver BEFORE INSERT OR UPDATE OF driver_id,compensation_id ON public.rides FOR EACH ROW EXECUTE FUNCTION public.guard_compensation_driver();
COMMENT ON TABLE public.driver_ride_facts IS 'Accepted non-test ride attempts; historical cancellation actor may be unknown; aggregates must not claim complete pre-integration redispatch history.';