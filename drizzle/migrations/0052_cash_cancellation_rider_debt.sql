ALTER TABLE public.rider_debts DROP CONSTRAINT IF EXISTS rider_debts_kind_check;
ALTER TABLE public.rider_debts ADD CONSTRAINT rider_debts_kind_check CHECK (kind IN ('waiting_supplement','no_show','cancellation'));

CREATE OR REPLACE FUNCTION public.finish_cancellation_operation(_id uuid, _lease uuid, _result jsonb)
 RETURNS cancellation_operations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE o public.cancellation_operations; debt public.rider_debts;
BEGIN
SELECT * INTO o FROM public.cancellation_operations WHERE id=_id FOR UPDATE;
IF o.status='succeeded' THEN RETURN o; END IF;
IF NOT FOUND OR o.lease_token IS DISTINCT FROM _lease OR o.status<>'processing' THEN RAISE EXCEPTION 'Opération non détenue'; END IF;
IF coalesce(_result->>'status','')<>'succeeded' THEN RAISE EXCEPTION 'Paiement non confirmé'; END IF;
IF o.driver_id IS NOT NULL AND o.driver_cents>0 THEN PERFORM public.wallet_entry(o.driver_id,o.driver_cents::numeric/100,'cancellation_compensation',o.ride_id,'cancellation:'||o.id); END IF;
-- Cash rider declared absent, or cash rider cancelling after the free window:
-- StrasDrive pays the driver above, the rider owes the fee.
IF o.reason IN ('no_show','cancel') AND o.payment_method='cash' AND o.amount_cents>0
   AND EXISTS(SELECT 1 FROM public.cancellation_settings WHERE id=1 AND debt_enabled)
   AND EXISTS(SELECT 1 FROM public.rides WHERE id=o.ride_id AND NOT is_test)
THEN
  INSERT INTO public.rider_debts(kind,rider_id,ride_id,environment,initial_cents,final_cents,captured_cents,advanced_cents,repaid_cents,status,stripe_refs)
    VALUES(CASE WHEN o.reason='cancel' THEN 'cancellation' ELSE 'no_show' END,o.rider_id,o.ride_id,o.environment,o.amount_cents,o.amount_cents,0,o.amount_cents,0,'open','{}'::jsonb)
    ON CONFLICT (ride_id) DO NOTHING RETURNING * INTO debt;
  IF debt.id IS NOT NULL THEN
    INSERT INTO public.rider_debt_events(debt_id,kind,amount_cents,provider_ref,reason)
      VALUES (debt.id,'advance',debt.advanced_cents,'advance:'||o.ride_id,
        CASE WHEN o.reason='cancel' THEN 'Annulation tardive par le passager sur une course en espèces' ELSE 'Client absent déclaré sur une course en espèces' END);
    INSERT INTO public.device_restrictions(device_hash,debt_id,rider_id)
      SELECT device_hash,debt.id,o.rider_id FROM public.rider_devices WHERE rider_id=o.rider_id
      ON CONFLICT DO NOTHING;
  END IF;
END IF;
UPDATE public.cancellation_operations SET status='succeeded',completed_at=clock_timestamp(),provider_result=_result,lease_until=NULL,failure=NULL WHERE id=_id RETURNING * INTO o;
UPDATE public.rides SET cancellation_v2=cancellation_v2||jsonb_build_object('state','succeeded'),fare=fare||jsonb_build_object('cancellationDriverEarnings',o.driver_cents::numeric/100,'cancellationCommission',o.commission_cents::numeric/100) WHERE id=o.ride_id;
UPDATE public.driver_ride_facts SET received_commission_cents=CASE WHEN o.payment_method='cash' THEN 0 ELSE o.commission_cents END WHERE ride_id=o.ride_id AND driver_id=o.driver_id AND cancelled_at IS NOT NULL;
RETURN o; END $function$;

REVOKE ALL ON FUNCTION public.finish_cancellation_operation(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_cancellation_operation(uuid, uuid, jsonb) TO service_role;