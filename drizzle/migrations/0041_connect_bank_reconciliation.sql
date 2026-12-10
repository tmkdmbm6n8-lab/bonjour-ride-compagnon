CREATE TABLE public.connect_payout_settings (
 id smallint PRIMARY KEY CHECK (id=1), live_authorized boolean NOT NULL DEFAULT false
);
GRANT ALL ON public.connect_payout_settings TO service_role;
ALTER TABLE public.connect_payout_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.connect_payout_settings(id) VALUES (1);
CREATE TABLE public.connect_bank_operations (
 payout_id uuid PRIMARY KEY REFERENCES public.payouts(id),
 environment text NOT NULL CHECK (environment IN ('sandbox','live')),
 account_id text NOT NULL,
 amount_cents bigint NOT NULL CHECK (amount_cents>0),
 method text NOT NULL CHECK (method IN ('standard','instant')),
 transfer_id text UNIQUE,
 bank_payout_id text UNIQUE,
 bank_status text NOT NULL DEFAULT 'prepared' CHECK (bank_status IN ('prepared','transferred','pending','in_transit','paid','failed','canceled','manual_review','reversed')),
 actual_fee_cents bigint CHECK (actual_fee_cents>=0),
 fee_transaction_id text,
 failure text,
 last_checked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.connect_bank_operations TO service_role;
ALTER TABLE public.connect_bank_operations ENABLE ROW LEVEL SECURITY;
CREATE INDEX connect_bank_operations_pending ON public.connect_bank_operations(environment,last_checked_at,created_at) WHERE bank_status NOT IN ('paid','reversed');
CREATE TABLE public.connect_bank_events (
 environment text NOT NULL CHECK (environment IN ('sandbox','live')),
 event_id text NOT NULL,
 event_type text NOT NULL,
 object_id text NOT NULL,
 account_id text,
 processed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(environment,event_id)
);
GRANT ALL ON public.connect_bank_events TO service_role;
ALTER TABLE public.connect_bank_events ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.connect_disputes (
 environment text NOT NULL CHECK (environment IN ('sandbox','live')),
 dispute_id text NOT NULL,
 account_id text NOT NULL DEFAULT '',
 charge_id text NOT NULL,
 amount_cents bigint NOT NULL CHECK(amount_cents>=0),
 currency text NOT NULL,
 status text NOT NULL,
 reason text NOT NULL,
 evidence_due_at timestamptz,
 last_checked_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(environment,dispute_id)
);
GRANT ALL ON public.connect_disputes TO service_role;
ALTER TABLE public.connect_disputes ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.finish_connect_bank_operation(_payout uuid,_status text,_transfer text,_bank text,_fee bigint,_fee_ref text,_failure text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE op connect_bank_operations; po payouts;
BEGIN
 SELECT * INTO op FROM connect_bank_operations WHERE payout_id=_payout FOR UPDATE;
 IF op.payout_id IS NULL THEN RAISE EXCEPTION 'Opération bancaire introuvable'; END IF;
 SELECT * INTO po FROM payouts WHERE id=_payout FOR UPDATE;
 IF _status NOT IN ('transferred','pending','in_transit','paid','failed','canceled','manual_review','reversed') OR (_fee IS NOT NULL AND (_fee<0 OR _fee_ref IS NULL)) THEN RAISE EXCEPTION 'Résultat bancaire invalide'; END IF;
 IF op.transfer_id IS NOT NULL AND _transfer IS DISTINCT FROM op.transfer_id THEN RAISE EXCEPTION 'Transfert incohérent'; END IF;
 IF op.bank_payout_id IS NOT NULL AND _bank IS DISTINCT FROM op.bank_payout_id THEN RAISE EXCEPTION 'Versement incohérent'; END IF;
 IF op.bank_status='reversed' THEN RETURN; END IF;
 IF op.bank_status='paid' AND _status NOT IN ('paid','failed','manual_review','reversed') THEN RETURN; END IF;
 IF _status='paid' AND (_bank IS NULL OR _transfer IS NULL) THEN RAISE EXCEPTION 'Preuve bancaire manquante'; END IF;
 IF _status='reversed' AND _transfer IS NULL THEN RAISE EXCEPTION 'Retour de fonds non confirmé'; END IF;
 UPDATE connect_bank_operations SET bank_status=_status,transfer_id=_transfer,bank_payout_id=_bank,
 actual_fee_cents=coalesce(_fee,actual_fee_cents),fee_transaction_id=coalesce(_fee_ref,fee_transaction_id),failure=left(_failure,500),last_checked_at=now() WHERE payout_id=_payout;
 IF _status='paid' THEN
  UPDATE payouts SET status='paid',provider_id=_bank,paid_at=coalesce(paid_at,now()),failure=NULL WHERE id=_payout AND status='pending';
 ELSIF _status='reversed' AND po.status IN ('pending','paid') THEN
  UPDATE payouts SET status='failed',failure='Retour intégral des fonds confirmé' WHERE id=_payout;
  PERFORM wallet_entry(po.driver_id,po.amount+po.fee,'payout_reversal',NULL,'payout-reversal:'||po.id);
 END IF;
 IF _status IN ('paid','reversed') THEN PERFORM finish_withdrawal_request(w.id) FROM withdrawal_requests w WHERE w.payout_id=_payout; END IF;
END $$;
REVOKE ALL ON FUNCTION public.finish_connect_bank_operation(uuid,text,text,text,bigint,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_connect_bank_operation(uuid,text,text,text,bigint,text,text) TO service_role;