CREATE OR REPLACE FUNCTION public.prepare_confirmed_ride_cancellation(_ride uuid,_actor uuid,_reason text,_environment text,_expected bigint) RETURNS public.cancellation_operations LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.cancellation_operations;
BEGIN
o:=public.prepare_ride_cancellation(_ride,_actor,_reason,_environment);
IF _expected IS NOT NULL AND o.amount_cents<>_expected THEN RAISE EXCEPTION 'Les frais ont changé. Confirmez le nouveau montant avant d’annuler.'; END IF;
RETURN o; END $$;
REVOKE ALL ON FUNCTION public.prepare_confirmed_ride_cancellation(uuid,uuid,text,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_confirmed_ride_cancellation(uuid,uuid,text,text,bigint) TO service_role;
CREATE OR REPLACE FUNCTION public.reconcile_prepaid_cancellation_credit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE credit_cents bigint; balance numeric;
BEGIN
IF NEW.status='succeeded' AND OLD.status<>'succeeded' AND NEW.payment_snapshot ? 'stripeSessionId' THEN
credit_cents:=(NEW.provider_result->>'prepaidCreditCents')::bigint;
IF credit_cents IS NULL OR credit_cents<0 OR NOT EXISTS(SELECT 1 FROM public.wallet_transactions w WHERE w.user_id=NEW.rider_id AND w.provider_id=NEW.payment_snapshot->>'stripeSessionId' AND w.amount=credit_cents::numeric/100) THEN RAISE EXCEPTION 'Crédit prépayé non réconcilié'; END IF;
SELECT p.balance INTO balance FROM public.profiles p WHERE id=NEW.rider_id FOR UPDATE;
IF balance<credit_cents::numeric/100 THEN RAISE EXCEPTION 'Fonds prépayés déjà utilisés ; examen requis'; END IF;
PERFORM public.wallet_entry(NEW.rider_id,-credit_cents::numeric/100,'prepaid_cancellation_release',NEW.ride_id,'prepaid-cancellation:'||NEW.id);
END IF;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.reconcile_prepaid_cancellation_credit() FROM PUBLIC,anon,authenticated;
ALTER TABLE public.chained_ride_offers ADD COLUMN eta_refresh_at timestamptz;
CREATE OR REPLACE FUNCTION public.claim_chained_eta_refresh(_ride uuid,_driver uuid) RETURNS public.chained_ride_offers LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.chained_ride_offers;
BEGIN
SELECT * INTO o FROM public.chained_ride_offers WHERE ride_id=_ride AND driver_id=_driver FOR UPDATE;
IF NOT FOUND OR o.reserved_at IS NULL OR o.released_at IS NOT NULL OR o.promoted_at IS NOT NULL OR o.route_at>clock_timestamp()-interval '45 seconds' OR o.eta_refresh_at>clock_timestamp()-interval '45 seconds' THEN RETURN NULL; END IF;
UPDATE public.chained_ride_offers SET eta_refresh_at=clock_timestamp() WHERE ride_id=_ride AND driver_id=_driver RETURNING * INTO o;
RETURN o; END $$;
REVOKE ALL ON FUNCTION public.claim_chained_eta_refresh(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_chained_eta_refresh(uuid,uuid) TO service_role;