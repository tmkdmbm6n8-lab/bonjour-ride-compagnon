ALTER TABLE public.cancellation_settings ADD COLUMN IF NOT EXISTS debt_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE public.rider_debts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id uuid NOT NULL,
  ride_id uuid NOT NULL UNIQUE,
  environment text NOT NULL,
  initial_cents bigint NOT NULL CHECK (initial_cents >= 0),
  final_cents bigint NOT NULL CHECK (final_cents > 0),
  captured_cents bigint NOT NULL CHECK (captured_cents >= 0),
  advanced_cents bigint NOT NULL CHECK (advanced_cents > 0),
  regularization_fee_cents bigint CHECK (regularization_fee_cents >= 0),
  regularization_fee_source text,
  repaid_cents bigint NOT NULL DEFAULT 0 CHECK (repaid_cents >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','settled','disputed','written_off')),
  stripe_refs jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  CHECK (captured_cents + advanced_cents = final_cents)
);
CREATE INDEX rider_debts_rider_status_idx ON public.rider_debts (rider_id, status, created_at DESC);
ALTER TABLE public.rider_debts ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.rider_debts TO authenticated;
CREATE POLICY "Riders read own debts" ON public.rider_debts FOR SELECT TO authenticated USING (rider_id = (select auth.uid()));

CREATE TABLE public.rider_debt_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  debt_id uuid NOT NULL REFERENCES public.rider_debts(id),
  kind text NOT NULL CHECK (kind IN ('advance','repayment','fee_set','dispute','write_off','reopen','device_lift')),
  amount_cents bigint NOT NULL DEFAULT 0,
  provider_ref text UNIQUE,
  actor uuid,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rider_debt_events_debt_idx ON public.rider_debt_events (debt_id, created_at DESC);
ALTER TABLE public.rider_debt_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.rider_debt_events TO authenticated;
CREATE POLICY "Riders read own debt events" ON public.rider_debt_events FOR SELECT TO authenticated
  USING (debt_id IN (SELECT id FROM public.rider_debts WHERE rider_id = (select auth.uid())));

CREATE TABLE public.device_restrictions (
  device_hash text NOT NULL CHECK (device_hash ~ '^[0-9a-f]{64}$'),
  debt_id uuid NOT NULL REFERENCES public.rider_debts(id),
  rider_id uuid NOT NULL,
  source text NOT NULL DEFAULT 'install_id',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','lifted','disputed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  lifted_at timestamptz,
  PRIMARY KEY (device_hash, debt_id)
);
CREATE INDEX device_restrictions_rider_idx ON public.device_restrictions (rider_id);
CREATE INDEX device_restrictions_debt_idx ON public.device_restrictions (debt_id);
ALTER TABLE public.device_restrictions ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rider_devices (
  device_hash text NOT NULL CHECK (device_hash ~ '^[0-9a-f]{64}$'),
  rider_id uuid NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_hash, rider_id)
);
CREATE INDEX rider_devices_rider_idx ON public.rider_devices (rider_id);
ALTER TABLE public.rider_devices ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.rider_debt_due_cents(d public.rider_debts) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
  SELECT greatest(0, d.advanced_cents + coalesce(d.regularization_fee_cents,0) - d.repaid_cents)
$$;

CREATE OR REPLACE FUNCTION public.refresh_rider_debt_restrictions(_rider uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.rider_debts WHERE rider_id=_rider AND status='open') THEN
    UPDATE public.device_restrictions SET status='lifted', lifted_at=clock_timestamp()
      WHERE rider_id=_rider AND status='active';
  END IF;
END $$;

-- Card ride whose waiting supplement was refused: the authorized part is captured,
-- StrasDrive advances the rest, the driver is paid in full and the rider owes the advance.
CREATE OR REPLACE FUNCTION public.settle_card_ride_with_advance(_id uuid,_actor uuid,_bank_result jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.rides; earn numeric; final_c bigint; captured_c bigint; debt public.rider_debts;
BEGIN
SELECT * INTO r FROM public.rides WHERE id=_id FOR UPDATE;
IF r.driver_id IS DISTINCT FROM _actor OR NOT (r.payment ? 'intent_id') OR r.is_test THEN RAISE EXCEPTION 'Course non autorisée'; END IF;
IF r.status='completed' THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
final_c := round((r.fare->>'total')::numeric*100)::bigint;
captured_c := (_bank_result->>'capturedCents')::bigint;
IF r.status<>'in_progress' OR _bank_result->>'status'<>'partial' OR _bank_result->>'intentId' IS DISTINCT FROM r.payment->>'intent_id'
   OR captured_c IS NULL OR captured_c<=0 OR captured_c>=final_c
   OR (_bank_result->>'finalCents')::bigint IS DISTINCT FROM final_c THEN
  RAISE EXCEPTION 'Règlement bancaire partiel non confirmé'; END IF;
earn:=(r.fare->>'driverEarnings')::numeric;
PERFORM public.wallet_entry(r.driver_id,earn,'ride_earning',r.id,'authorized-ride:'||r.id);
INSERT INTO public.rider_debts(rider_id,ride_id,environment,initial_cents,final_cents,captured_cents,advanced_cents,stripe_refs)
  VALUES (r.rider_id,r.id,coalesce(_bank_result->>'environment','sandbox'),
    coalesce(round((r.fare->>'pickupWaitingBase')::numeric*100)::bigint, captured_c),
    final_c,captured_c,final_c-captured_c,
    jsonb_build_object('intentId',_bank_result->>'intentId','extraIntentId',_bank_result->>'extraIntentId','extraStatus',_bank_result->>'extraStatus'))
  ON CONFLICT (ride_id) DO NOTHING RETURNING * INTO debt;
IF debt.id IS NOT NULL THEN
  INSERT INTO public.rider_debt_events(debt_id,kind,amount_cents,provider_ref,reason)
    VALUES (debt.id,'advance',debt.advanced_cents,'advance:'||r.id,'Supplément d’attente refusé par la banque');
  INSERT INTO public.device_restrictions(device_hash,debt_id,rider_id)
    SELECT device_hash,debt.id,r.rider_id FROM public.rider_devices WHERE rider_id=r.rider_id
    ON CONFLICT DO NOTHING;
END IF;
UPDATE public.rides SET status='completed',completed_at=clock_timestamp(),
  payment=payment||jsonb_build_object('status','paid_with_advance','bankResult',_bank_result) WHERE id=r.id;
UPDATE public.drivers SET stats=jsonb_set(jsonb_set(stats,'{totalTrips}',to_jsonb(coalesce((stats->>'totalTrips')::int,0)+1)),'{totalEarnings}',to_jsonb(coalesce((stats->>'totalEarnings')::numeric,0)+earn)) WHERE user_id=r.driver_id;
RETURN jsonb_build_object('ok',true,'advancedCents',final_c-captured_c);
END $$;

-- Confirmed repayment; idempotent per Stripe reference.
CREATE OR REPLACE FUNCTION public.apply_rider_debt_payment(_debt uuid,_rider uuid,_provider text,_amount_cents bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.rider_debts; inserted uuid; due bigint;
BEGIN
IF _provider IS NULL OR _amount_cents IS NULL OR _amount_cents<=0 THEN RAISE EXCEPTION 'Paiement invalide'; END IF;
SELECT * INTO d FROM public.rider_debts WHERE id=_debt FOR UPDATE;
IF d.id IS NULL OR d.rider_id IS DISTINCT FROM _rider THEN RAISE EXCEPTION 'Dette introuvable'; END IF;
INSERT INTO public.rider_debt_events(debt_id,kind,amount_cents,provider_ref,reason)
  VALUES (d.id,'repayment',_amount_cents,_provider,'Régularisation confirmée par la banque')
  ON CONFLICT (provider_ref) DO NOTHING RETURNING id INTO inserted;
IF inserted IS NULL THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
UPDATE public.rider_debts SET repaid_cents=repaid_cents+_amount_cents,
  stripe_refs=stripe_refs||jsonb_build_object('lastRepayment',_provider)
  WHERE id=d.id RETURNING * INTO d;
due := public.rider_debt_due_cents(d);
IF due=0 AND d.status IN ('open','disputed') THEN
  UPDATE public.rider_debts SET status='settled',settled_at=clock_timestamp() WHERE id=d.id;
END IF;
PERFORM public.refresh_rider_debt_restrictions(d.rider_id);
RETURN jsonb_build_object('ok',true,'dueCents',due);
END $$;

CREATE OR REPLACE FUNCTION public.admin_rider_debt_action(_admin uuid,_debt uuid,_action text,_reason text,_amount_cents bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.rider_debts;
BEGIN
IF NOT public.has_role(_admin,'admin') THEN RAISE EXCEPTION 'Accès administrateur requis'; END IF;
IF length(trim(coalesce(_reason,'')))<5 THEN RAISE EXCEPTION 'Motif obligatoire'; END IF;
SELECT * INTO d FROM public.rider_debts WHERE id=_debt FOR UPDATE;
IF d.id IS NULL THEN RAISE EXCEPTION 'Dette introuvable'; END IF;
IF _action='set_fee' THEN
  IF _amount_cents IS NULL OR _amount_cents<0 THEN RAISE EXCEPTION 'Montant invalide'; END IF;
  UPDATE public.rider_debts SET regularization_fee_cents=_amount_cents,regularization_fee_source=left(_reason,500) WHERE id=d.id RETURNING * INTO d;
  IF public.rider_debt_due_cents(d)=0 AND d.status='open' THEN UPDATE public.rider_debts SET status='settled',settled_at=clock_timestamp() WHERE id=d.id; END IF;
ELSIF _action='dispute' THEN
  UPDATE public.rider_debts SET status='disputed' WHERE id=d.id AND status='open';
  UPDATE public.device_restrictions SET status='disputed' WHERE debt_id=d.id AND status='active';
ELSIF _action='reopen' THEN
  UPDATE public.rider_debts SET status='open' WHERE id=d.id AND status='disputed';
  UPDATE public.device_restrictions SET status='active' WHERE debt_id=d.id AND status='disputed';
ELSIF _action='write_off' THEN
  UPDATE public.rider_debts SET status='written_off',settled_at=clock_timestamp() WHERE id=d.id AND status IN ('open','disputed');
ELSIF _action='device_lift' THEN
  UPDATE public.device_restrictions SET status='lifted',lifted_at=clock_timestamp() WHERE debt_id=d.id AND status<>'lifted';
ELSE RAISE EXCEPTION 'Action inconnue'; END IF;
INSERT INTO public.rider_debt_events(debt_id,kind,amount_cents,actor,reason)
  VALUES (d.id,CASE _action WHEN 'set_fee' THEN 'fee_set' ELSE _action END,coalesce(_amount_cents,0),_admin,left(_reason,500));
PERFORM public.refresh_rider_debt_restrictions(d.rider_id);
RETURN jsonb_build_object('ok',true);
END $$;

REVOKE ALL ON FUNCTION public.settle_card_ride_with_advance(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.apply_rider_debt_payment(uuid,uuid,text,bigint) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.admin_rider_debt_action(uuid,uuid,text,text,bigint) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.refresh_rider_debt_restrictions(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.settle_card_ride_with_advance(uuid,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_rider_debt_payment(uuid,uuid,text,bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_rider_debt_action(uuid,uuid,text,text,bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_rider_debt_restrictions(uuid) TO service_role;