-- Run only against a disposable local PostgreSQL, never Lovable Cloud.
CREATE TABLE profiles(id uuid PRIMARY KEY,balance numeric NOT NULL);
CREATE TABLE payouts(id uuid PRIMARY KEY,driver_id uuid,fee numeric,kind text,status text);
CREATE TABLE connect_bank_operations(payout_id uuid PRIMARY KEY,bank_status text,actual_fee_cents bigint,charged_fee_cents bigint,reserved_fee_cents bigint);
CREATE TABLE withdrawal_requests(payout_id uuid,amount numeric,fee numeric,debit numeric);
CREATE TABLE wallet_transactions(provider_id text UNIQUE,amount numeric,type text);
CREATE FUNCTION wallet_entry(_driver uuid,_amount numeric,_type text,_ride uuid,_provider text) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE b numeric;
BEGIN
 IF EXISTS(SELECT 1 FROM wallet_transactions WHERE provider_id=_provider) THEN RETURN (SELECT balance FROM profiles WHERE id=_driver); END IF;
 UPDATE profiles SET balance=balance+_amount WHERE id=_driver RETURNING balance INTO b;
 INSERT INTO wallet_transactions VALUES(_provider,_amount,_type);
 RETURN b;
END $$;
-- This file is extracted verbatim from the project's applied migration by the runner.
\i :function_sql
INSERT INTO profiles VALUES('00000000-0000-0000-0000-000000000001',20);
INSERT INTO payouts VALUES('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',1,'early','paid');
INSERT INTO connect_bank_operations VALUES('00000000-0000-0000-0000-000000000002','paid',20,NULL,NULL);
INSERT INTO withdrawal_requests VALUES('00000000-0000-0000-0000-000000000002',9,1,10);
SELECT settle_connect_bank_fee('00000000-0000-0000-0000-000000000002');
DO $$ BEGIN
 IF (SELECT fee FROM payouts)<>0.70 THEN RAISE EXCEPTION '0,20 € Stripe + 0,50 € service doivent donner 0,70 €'; END IF;
 IF (SELECT balance FROM profiles)<>20.30 THEN RAISE EXCEPTION '0,30 € de provision doivent être restitués'; END IF;
 IF (SELECT debit FROM withdrawal_requests)<>9.70 THEN RAISE EXCEPTION 'Le débit définitif doit être 9,70 €'; END IF;
END $$;
SELECT settle_connect_bank_fee('00000000-0000-0000-0000-000000000002');
DO $$ BEGIN
 IF (SELECT count(*) FROM wallet_transactions)<>1 OR (SELECT balance FROM profiles)<>20.30 THEN RAISE EXCEPTION 'La répétition ne doit pas recréditer deux fois'; END IF;
END $$;
-- Unknown Stripe cost: no estimated fee may be finalized.
UPDATE connect_bank_operations SET actual_fee_cents=NULL,charged_fee_cents=NULL,reserved_fee_cents=NULL;
UPDATE payouts SET fee=1;
SELECT settle_connect_bank_fee('00000000-0000-0000-0000-000000000002');
DO $$ BEGIN
 IF (SELECT charged_fee_cents FROM connect_bank_operations) IS NOT NULL THEN RAISE EXCEPTION 'Frais inconnus : ne rien facturer définitivement'; END IF;
END $$;
-- Cost above the approved provision: no additional driver debit.
UPDATE connect_bank_operations SET actual_fee_cents=200;
SELECT settle_connect_bank_fee('00000000-0000-0000-0000-000000000002');
DO $$ BEGIN
 IF (SELECT fee FROM payouts)<>1 THEN RAISE EXCEPTION 'Ne pas dépasser la provision autorisée de 1 €'; END IF;
END $$;
-- Weekly payouts remain free even if Stripe charges the platform.
UPDATE connect_bank_operations SET charged_fee_cents=NULL;
UPDATE payouts SET kind='weekly',fee=0;
SELECT settle_connect_bank_fee('00000000-0000-0000-0000-000000000002');
DO $$ BEGIN
 IF (SELECT charged_fee_cents FROM connect_bank_operations)<>0 THEN RAISE EXCEPTION 'Virement hebdomadaire gratuit'; END IF;
END $$;