ALTER TABLE public.connect_bank_operations ADD COLUMN reserved_fee_cents bigint CHECK(reserved_fee_cents>=0), ADD COLUMN charged_fee_cents bigint CHECK(charged_fee_cents>=0);
CREATE OR REPLACE FUNCTION public.request_connect_withdrawal(_driver uuid,_debit numeric,_fee numeric,_environment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b numeric; w withdrawal_requests; expected numeric;
BEGIN
 IF _environment IS NULL OR _environment NOT IN ('sandbox','live') THEN RAISE EXCEPTION 'Environnement invalide'; END IF;
 IF _environment='live' AND NOT coalesce((SELECT live_authorized FROM connect_payout_settings WHERE id=1),false) THEN RAISE EXCEPTION 'Versements réels non autorisés'; END IF;
 IF NOT has_role(_driver,'driver') THEN RAISE EXCEPTION 'Réservé aux chauffeurs'; END IF;
 expected:=greatest(1.00,greatest(0.50,round(_debit*0.01,2))+0.50);
 IF _debit IS NULL OR _fee IS NULL OR _debit<>round(_debit,2) OR _fee<>expected OR _debit<10 OR _debit<=_fee THEN RAISE EXCEPTION 'Provision de retrait invalide'; END IF;
 SELECT balance INTO b FROM profiles WHERE id=_driver FOR UPDATE;
 IF b IS NULL THEN RAISE EXCEPTION 'Compte introuvable'; END IF;
 SELECT * INTO w FROM withdrawal_requests WHERE driver_id=_driver AND status IN ('pending','processing');
 IF w.id IS NOT NULL THEN
  IF w.status='pending' AND w.debit=_debit AND w.fee=_fee THEN RETURN withdrawal_json(w); END IF;
  RAISE EXCEPTION 'Une demande est déjà en cours';
 END IF;
 IF b<_debit THEN RAISE EXCEPTION 'Solde insuffisant'; END IF;
 IF coalesce((SELECT payout->>'stripeAccountId' FROM drivers WHERE user_id=_driver),'')='' THEN RAISE EXCEPTION 'Coordonnées bancaires requises'; END IF;
 INSERT INTO withdrawal_requests(driver_id,amount,fee,debit) VALUES(_driver,_debit-_fee,_fee,_debit) RETURNING * INTO w;
 RETURN withdrawal_json(w);
END $$;
CREATE OR REPLACE FUNCTION public.approve_connect_withdrawal(_request uuid,_actor uuid,_environment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result jsonb; pid uuid;
BEGIN
 IF _environment IS NULL OR _environment NOT IN ('sandbox','live') THEN RAISE EXCEPTION 'Environnement invalide'; END IF;
 IF _environment='live' AND NOT coalesce((SELECT live_authorized FROM connect_payout_settings WHERE id=1),false) THEN RAISE EXCEPTION 'Versements réels non autorisés'; END IF;
 result:=approve_withdrawal(_request,_actor);
 pid:=(result->>'payout_id')::uuid;
 UPDATE wallet_transactions SET type='payout_fee_reserve' WHERE provider_id='payout-fee:'||pid AND type='payout_fee';
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.settle_connect_bank_fee(_payout uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE op connect_bank_operations; po payouts; reserved bigint; charged bigint; released bigint;
BEGIN
 SELECT * INTO op FROM connect_bank_operations WHERE payout_id=_payout FOR UPDATE;
 IF op.payout_id IS NULL OR op.bank_status<>'paid' OR op.actual_fee_cents IS NULL OR op.charged_fee_cents IS NOT NULL THEN RETURN; END IF;
 SELECT * INTO po FROM payouts WHERE id=_payout FOR UPDATE;
 IF po.status<>'paid' THEN RETURN; END IF;
 reserved:=round(po.fee*100)::bigint;
 charged:=CASE WHEN po.kind='weekly' THEN 0 ELSE least(reserved,op.actual_fee_cents+50) END;
 released:=reserved-charged;
 IF released>0 THEN PERFORM wallet_entry(po.driver_id,released::numeric/100,'payout_fee_release',NULL,'payout-fee-release:'||po.id); END IF;
 UPDATE connect_bank_operations SET reserved_fee_cents=reserved,charged_fee_cents=charged WHERE payout_id=_payout;
 UPDATE payouts SET fee=charged::numeric/100 WHERE id=_payout;
 UPDATE withdrawal_requests SET fee=charged::numeric/100,debit=amount+charged::numeric/100 WHERE payout_id=_payout;
END $$;
REVOKE ALL ON FUNCTION public.request_connect_withdrawal(uuid,numeric,numeric,text), public.approve_connect_withdrawal(uuid,uuid,text), public.settle_connect_bank_fee(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_connect_withdrawal(uuid,numeric,numeric,text), public.approve_connect_withdrawal(uuid,uuid,text), public.settle_connect_bank_fee(uuid) TO service_role;