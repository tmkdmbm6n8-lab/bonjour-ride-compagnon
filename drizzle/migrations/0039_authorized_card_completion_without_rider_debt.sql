CREATE OR REPLACE FUNCTION public.settle_authorized_card_ride(_id uuid,_actor uuid,_bank_result jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.rides; earn numeric;
BEGIN
SELECT * INTO r FROM public.rides WHERE id=_id FOR UPDATE;
IF r.driver_id IS DISTINCT FROM _actor OR NOT (r.payment ? 'intent_id') OR r.is_test THEN RAISE EXCEPTION 'Course non autorisée'; END IF;
IF r.status='completed' THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
IF r.status<>'in_progress' OR _bank_result->>'status'<>'succeeded' OR (_bank_result->>'amountCents')::bigint IS DISTINCT FROM round((r.fare->>'total')::numeric*100)::bigint THEN RAISE EXCEPTION 'Règlement bancaire non confirmé'; END IF;
earn:=(r.fare->>'driverEarnings')::numeric;
PERFORM public.wallet_entry(r.driver_id,earn,'ride_earning',r.id,'authorized-ride:'||r.id);
UPDATE public.rides SET status='completed',completed_at=clock_timestamp(),payment=payment||jsonb_build_object('status','paid','bankResult',_bank_result) WHERE id=r.id;
UPDATE public.drivers SET stats=jsonb_set(jsonb_set(stats,'{totalTrips}',to_jsonb(coalesce((stats->>'totalTrips')::int,0)+1)),'{totalEarnings}',to_jsonb(coalesce((stats->>'totalEarnings')::numeric,0)+earn)) WHERE user_id=r.driver_id;
RETURN jsonb_build_object('ok',true); END $$;
REVOKE ALL ON FUNCTION public.settle_authorized_card_ride(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.settle_authorized_card_ride(uuid,uuid,jsonb) TO service_role;