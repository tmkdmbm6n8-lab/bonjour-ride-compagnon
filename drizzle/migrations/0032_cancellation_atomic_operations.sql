CREATE OR REPLACE FUNCTION public.prepare_ride_cancellation(_ride uuid,_actor uuid,_reason text,_environment text) RETURNS public.cancellation_operations LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.rides; s public.cancellation_settings; o public.cancellation_operations; actor text; reason text; amount bigint:=0; commission bigint; anomalous boolean; stamp timestamptz:=clock_timestamp();
BEGIN
SELECT * INTO s FROM public.cancellation_settings WHERE id=1;
IF NOT s.finance_enabled OR _environment NOT IN ('sandbox','live') OR (_environment='live' AND NOT s.live_authorized) THEN RAISE EXCEPTION 'Nouvelles opérations financières désactivées'; END IF;
SELECT * INTO r FROM public.rides WHERE id=_ride FOR UPDATE;
IF NOT FOUND OR _actor NOT IN (r.rider_id,coalesce(r.driver_id,r.rider_id)) THEN RAISE EXCEPTION 'Course inaccessible'; END IF;
SELECT * INTO o FROM public.cancellation_operations WHERE ride_id=_ride;
IF FOUND THEN RETURN o; END IF;
IF r.status NOT IN ('searching','accepted','arrived','queued') THEN RAISE EXCEPTION 'Annulation impossible'; END IF;
actor:=CASE WHEN _actor=r.rider_id THEN 'rider' ELSE 'driver' END;
reason:=CASE WHEN _reason IN ('no_show','advance_refused') THEN _reason ELSE 'cancel' END;
IF actor='driver' AND reason='cancel' THEN RAISE EXCEPTION 'Annulation chauffeur à remettre en recherche'; END IF;
SELECT EXISTS(SELECT 1 FROM public.ride_approach_anomalies WHERE ride_id=r.id AND driver_id=r.driver_id) INTO anomalous;
IF reason='advance_refused' THEN
IF actor<>'driver' OR r.status<>'arrived' OR r.arrived_at IS NULL OR r.payment->>'method'<>'cash' OR coalesce((r.route->>'distanceMeters')::numeric,0)<10000 THEN RAISE EXCEPTION 'Motif indisponible'; END IF;
ELSIF reason='no_show' THEN
IF actor<>'driver' OR r.status<>'arrived' OR r.arrived_at IS NULL OR stamp<r.arrived_at+interval '7 minutes' THEN RAISE EXCEPTION 'Attente de sept minutes requise'; END IF;
amount:=CASE WHEN coalesce((r.route->>'distanceMeters')::numeric,0)>=10000 THEN round((r.fare->>'total')::numeric*50)::bigint ELSE 727 END;
ELSIF actor='rider' AND r.status IN ('accepted','arrived') AND NOT anomalous THEN
IF r.accepted_at IS NULL THEN RAISE EXCEPTION 'Acceptation non horodatée'; END IF;
IF stamp>=r.accepted_at+interval '3 minutes' THEN amount:=727; END IF;
END IF;
IF r.is_test THEN amount:=0; END IF;
commission:=round(amount*coalesce((r.fare->>'platformCommission')::numeric,10)/100)::bigint;
INSERT INTO public.cancellation_operations(ride_id,rider_id,driver_id,actor,reason,environment,payment_method,payment_snapshot,fare_snapshot,amount_cents,driver_cents,commission_cents,platform_cost_cents)
VALUES(r.id,r.rider_id,r.driver_id,actor,reason,_environment,coalesce(r.payment->>'method','wallet'),r.payment,r.fare,amount,amount-commission,commission,CASE WHEN r.payment->>'method'='cash' THEN amount-commission ELSE 0 END) RETURNING * INTO o;
UPDATE public.rides SET status='cancelled',offer_driver_id=NULL,offer_expires_at=NULL,cancellation_v2=jsonb_build_object('operationId',o.id,'actor',actor,'reason',reason,'at',stamp,'amountCents',amount,'state','prepared'),fare=fare||jsonb_build_object('cancellationReason',reason,'cancellationFee',amount::numeric/100) WHERE id=r.id;
IF actor='rider' AND anomalous AND r.status IN ('accepted','arrived') AND NOT r.is_test AND s.compensation_enabled THEN
INSERT INTO public.rider_compensations(rider_id,source_ride_id,excluded_driver_id) VALUES(r.rider_id,r.id,r.driver_id) ON CONFLICT(source_ride_id) DO NOTHING;
INSERT INTO public.cancellation_notifications(event_key,user_id,kind,ride_id) VALUES('compensation:'||r.id,r.rider_id,'compensation',r.id) ON CONFLICT DO NOTHING;
END IF;
RETURN o;
END $$;
REVOKE ALL ON FUNCTION public.prepare_ride_cancellation(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_ride_cancellation(uuid,uuid,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.claim_cancellation_operation(_id uuid) RETURNS public.cancellation_operations LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.cancellation_operations; s public.cancellation_settings;
BEGIN
SELECT * INTO s FROM public.cancellation_settings WHERE id=1;
SELECT * INTO o FROM public.cancellation_operations WHERE id=_id FOR UPDATE;
IF NOT FOUND OR NOT s.finance_enabled OR (o.environment='live' AND NOT s.live_authorized) OR o.status='succeeded' OR (o.lease_until IS NOT NULL AND o.lease_until>clock_timestamp()) THEN RETURN NULL; END IF;
UPDATE public.cancellation_operations SET status='processing',lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes',attempts=attempts+1 WHERE id=_id RETURNING * INTO o;
RETURN o; END $$;
REVOKE ALL ON FUNCTION public.claim_cancellation_operation(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_cancellation_operation(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.finish_cancellation_operation(_id uuid,_lease uuid,_result jsonb) RETURNS public.cancellation_operations LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.cancellation_operations;
BEGIN
SELECT * INTO o FROM public.cancellation_operations WHERE id=_id FOR UPDATE;
IF o.status='succeeded' THEN RETURN o; END IF;
IF NOT FOUND OR o.lease_token IS DISTINCT FROM _lease OR o.status<>'processing' THEN RAISE EXCEPTION 'Opération non détenue'; END IF;
IF coalesce(_result->>'status','')<>'succeeded' THEN RAISE EXCEPTION 'Paiement non confirmé'; END IF;
IF o.driver_id IS NOT NULL AND o.driver_cents>0 THEN PERFORM public.wallet_entry(o.driver_id,o.driver_cents::numeric/100,'cancellation_compensation',o.ride_id,'cancellation:'||o.id); END IF;
UPDATE public.cancellation_operations SET status='succeeded',completed_at=clock_timestamp(),provider_result=_result,lease_until=NULL,failure=NULL WHERE id=_id RETURNING * INTO o;
UPDATE public.rides SET cancellation_v2=cancellation_v2||jsonb_build_object('state','succeeded'),fare=fare||jsonb_build_object('cancellationDriverEarnings',o.driver_cents::numeric/100,'cancellationCommission',o.commission_cents::numeric/100) WHERE id=o.ride_id;
UPDATE public.driver_ride_facts SET received_commission_cents=CASE WHEN o.payment_method='cash' THEN 0 ELSE o.commission_cents END WHERE ride_id=o.ride_id AND driver_id=o.driver_id AND cancelled_at IS NOT NULL;
RETURN o; END $$;
REVOKE ALL ON FUNCTION public.finish_cancellation_operation(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_cancellation_operation(uuid,uuid,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.reserve_rider_compensation(_rider uuid,_booking uuid) RETURNS public.rider_compensations LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.rider_compensations;
BEGIN
PERFORM pg_advisory_xact_lock(hashtext('compensation:'||_rider));
IF NOT EXISTS(SELECT 1 FROM public.cancellation_settings WHERE id=1 AND compensation_enabled AND finance_enabled) THEN RETURN NULL; END IF;
SELECT * INTO c FROM public.rider_compensations WHERE rider_id=_rider AND (status='available' OR (status='reserved' AND reserved_booking_id=_booking)) ORDER BY created_at LIMIT 1 FOR UPDATE;
IF NOT FOUND THEN RETURN NULL; END IF;
IF _booking IS NOT NULL THEN UPDATE public.rider_compensations SET status='reserved',reserved_booking_id=_booking WHERE id=c.id RETURNING * INTO c; END IF;
RETURN c; END $$;
REVOKE ALL ON FUNCTION public.reserve_rider_compensation(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_rider_compensation(uuid,uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.consume_rider_compensation(_ride uuid,_compensation uuid,_booking uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.rides; c public.rider_compensations;
BEGIN
SELECT * INTO r FROM public.rides WHERE id=_ride FOR UPDATE;
SELECT * INTO c FROM public.rider_compensations WHERE id=_compensation FOR UPDATE;
IF c.status='used' AND c.used_ride_id=_ride THEN RETURN; END IF;
IF c.rider_id IS DISTINCT FROM r.rider_id OR c.status='used' OR (c.status='reserved' AND c.reserved_booking_id IS DISTINCT FROM _booking) THEN RAISE EXCEPTION 'Compensation déjà utilisée ou réservée'; END IF;
IF round((r.fare->'compensation'->>'originalTotal')::numeric*100)-round((r.fare->'compensation'->>'originalTotal')::numeric*10)<>round((r.fare->>'total')::numeric*100) THEN RAISE EXCEPTION 'Tarif de compensation invalide'; END IF;
UPDATE public.rider_compensations SET status='used',used_ride_id=_ride,used_at=clock_timestamp() WHERE id=c.id;
UPDATE public.rides SET compensation_id=c.id WHERE id=_ride;
END $$;
REVOKE ALL ON FUNCTION public.consume_rider_compensation(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rider_compensation(uuid,uuid,uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.fraud_admin_decision(_admin uuid,_driver uuid,_action text,_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
IF NOT public.has_role(_admin,'admin') THEN RAISE EXCEPTION 'Accès administrateur requis'; END IF;
IF _action NOT IN ('note','reviewing','dismissed','temporary_suspension','permanent_suspension','reactivate') OR length(trim(_reason))<3 OR length(_reason)>2000 THEN RAISE EXCEPTION 'Décision invalide'; END IF;
PERFORM 1 FROM public.driver_fraud_cases WHERE driver_id=_driver FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
INSERT INTO public.driver_fraud_decisions(driver_id,admin_id,action,reason) VALUES(_driver,_admin,_action,_reason);
IF _action<>'note' THEN UPDATE public.driver_fraud_cases SET status=CASE WHEN _action='reactivate' THEN 'dismissed' ELSE _action END,updated_at=clock_timestamp() WHERE driver_id=_driver; END IF;
IF _action IN ('temporary_suspension','permanent_suspension') THEN UPDATE public.drivers SET is_approved=false,is_online=false,documents_override=false WHERE user_id=_driver; END IF;
IF _action='reactivate' THEN UPDATE public.drivers SET is_approved=true,is_online=false,documents_override=false WHERE user_id=_driver; END IF;
END $$;
REVOKE ALL ON FUNCTION public.fraud_admin_decision(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fraud_admin_decision(uuid,uuid,text,text) TO service_role;