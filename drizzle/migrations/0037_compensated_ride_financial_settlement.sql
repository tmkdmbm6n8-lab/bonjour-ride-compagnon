CREATE TABLE public.ride_compensation_funding(ride_id uuid PRIMARY KEY,compensation_id uuid NOT NULL,rider_discount_cents bigint NOT NULL,original_total_cents bigint NOT NULL,platform_commission_cents bigint NOT NULL,driver_earnings_cents bigint NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.ride_compensation_funding TO service_role;
ALTER TABLE public.ride_compensation_funding ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.settle_compensated_ride(_id uuid,_actor uuid,_bank_result jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.rides; total numeric; earn numeric; fee numeric; discount numeric;
BEGIN
SELECT * INTO r FROM public.rides WHERE id=_id FOR UPDATE;
IF r.driver_id IS DISTINCT FROM _actor OR r.compensation_id IS NULL OR r.is_test THEN RAISE EXCEPTION 'Course non autorisée'; END IF;
IF r.status='completed' THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
IF r.status<>'in_progress' THEN RAISE EXCEPTION 'Course non autorisée'; END IF;
total:=(r.fare->>'total')::numeric; earn:=(r.fare->>'driverEarnings')::numeric; fee:=(r.fare->>'platformFee')::numeric;discount:=(r.fare->'compensation'->>'amount')::numeric;
IF r.payment->>'method'='cash' THEN
IF discount>0 THEN PERFORM public.wallet_entry(r.driver_id,discount,'compensation_subsidy',r.id,'ride-subsidy:'||r.id); END IF;
IF fee>0 THEN PERFORM public.wallet_entry(r.driver_id,-fee,'cash_commission',r.id,'compensated-cash-commission:'||r.id); END IF;
ELSIF r.payment ? 'intent_id' THEN
IF _bank_result->>'status'<>'succeeded' OR (_bank_result->>'amountCents')::bigint<>round(total*100)::bigint THEN RAISE EXCEPTION 'Capture bancaire non confirmée'; END IF;
PERFORM public.wallet_entry(r.driver_id,earn,'ride_earning',r.id,'compensated-ride:'||r.id);
ELSE
PERFORM public.wallet_entry(r.rider_id,-total,'ride_payment',r.id,'compensated-rider:'||r.id);
PERFORM public.wallet_entry(r.driver_id,earn,'ride_earning',r.id,'compensated-ride:'||r.id);
END IF;
INSERT INTO public.ride_compensation_funding(ride_id,compensation_id,rider_discount_cents,original_total_cents,platform_commission_cents,driver_earnings_cents) VALUES(r.id,r.compensation_id,round(discount*100),round((r.fare->'compensation'->>'originalTotal')::numeric*100),round(fee*100),round(earn*100));
UPDATE public.rides SET status='completed',completed_at=clock_timestamp(),payment=payment||jsonb_build_object('compensationFunding',true,'bankResult',_bank_result) WHERE id=r.id;
UPDATE public.drivers SET stats=jsonb_set(jsonb_set(stats,'{totalTrips}',to_jsonb(coalesce((stats->>'totalTrips')::int,0)+1)),'{totalEarnings}',to_jsonb(coalesce((stats->>'totalEarnings')::numeric,0)+earn)) WHERE user_id=r.driver_id;
RETURN jsonb_build_object('ok',true); END $$;
REVOKE ALL ON FUNCTION public.settle_compensated_ride(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.settle_compensated_ride(uuid,uuid,jsonb) TO service_role;