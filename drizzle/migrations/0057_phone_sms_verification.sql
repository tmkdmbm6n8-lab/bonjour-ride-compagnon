ALTER TABLE public.profiles ADD COLUMN phone_verified_at timestamptz, ADD COLUMN phone_verification_required boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ALTER COLUMN phone_verification_required SET DEFAULT true;
CREATE TABLE public.phone_verifications (id uuid PRIMARY KEY, scope text NOT NULL CHECK(scope IN ('signup','change')), subject text NOT NULL, phone text NOT NULL, code_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes', attempts integer NOT NULL DEFAULT 0, sent boolean NOT NULL DEFAULT false, verified_at timestamptz, consumed_at timestamptz);
CREATE INDEX phone_verifications_subject_idx ON public.phone_verifications(subject,created_at DESC);
CREATE INDEX phone_verifications_expiry_idx ON public.phone_verifications(expires_at);
CREATE TABLE public.phone_sms_limits (key text PRIMARY KEY, bucket timestamptz NOT NULL, count integer NOT NULL);
GRANT ALL ON public.phone_verifications,public.phone_sms_limits TO service_role;
REVOKE ALL ON public.phone_verifications,public.phone_sms_limits FROM anon,authenticated;
ALTER TABLE public.phone_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.phone_sms_limits ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.reserve_phone_sms(p_id uuid,p_scope text,p_subject text,p_phone text,p_code_hash text,p_requester text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE last_sent timestamptz; k text; cap integer; n integer; hour_start timestamptz:=date_trunc('hour',now());
BEGIN
PERFORM pg_advisory_xact_lock(hashtext('phone-sms-global'));
DELETE FROM public.phone_verifications WHERE expires_at < now()-interval '24 hours';
DELETE FROM public.phone_sms_limits WHERE bucket < now()-interval '24 hours';
SELECT max(created_at) INTO last_sent FROM public.phone_verifications WHERE subject=p_subject OR phone=p_phone;
IF last_sent>now()-interval '60 seconds' THEN RETURN jsonb_build_object('error','Patientez une minute avant de demander un nouveau code.'); END IF;
FOREACH k IN ARRAY ARRAY['subject:'||p_subject,'phone:'||p_phone,'requester:'||p_requester,'global'] LOOP
 cap:=CASE WHEN k='global' THEN 1000 WHEN k LIKE 'requester:%' THEN 20 ELSE 5 END;
 SELECT count INTO n FROM public.phone_sms_limits WHERE key=k AND bucket=hour_start;
 IF coalesce(n,0)>=cap THEN RETURN jsonb_build_object('error','Trop de SMS demandés. Réessayez dans une heure.'); END IF;
END LOOP;
FOREACH k IN ARRAY ARRAY['subject:'||p_subject,'phone:'||p_phone,'requester:'||p_requester,'global'] LOOP
 INSERT INTO public.phone_sms_limits(key,bucket,count) VALUES(k,hour_start,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN phone_sms_limits.bucket=hour_start THEN phone_sms_limits.count+1 ELSE 1 END,bucket=hour_start;
END LOOP;
UPDATE public.phone_verifications SET consumed_at=now() WHERE subject=p_subject AND consumed_at IS NULL;
INSERT INTO public.phone_verifications(id,scope,subject,phone,code_hash) VALUES(p_id,p_scope,p_subject,p_phone,p_code_hash);
RETURN jsonb_build_object('ok',true);
END $$;
CREATE FUNCTION public.check_phone_sms(p_id uuid,p_scope text,p_subject text,p_code_hash text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v public.phone_verifications;
BEGIN
SELECT * INTO v FROM public.phone_verifications WHERE id=p_id AND scope=p_scope AND subject=p_subject FOR UPDATE;
IF NOT FOUND OR NOT v.sent OR v.consumed_at IS NOT NULL OR v.expires_at<=now() OR v.attempts>=5 THEN RETURN jsonb_build_object('error','Code expiré ou indisponible. Demandez un nouveau SMS.'); END IF;
IF v.verified_at IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'phone',v.phone); END IF;
UPDATE public.phone_verifications SET attempts=attempts+1 WHERE id=v.id;
IF v.code_hash<>p_code_hash THEN RETURN jsonb_build_object('error','Code incorrect.'); END IF;
UPDATE public.phone_verifications SET verified_at=now() WHERE id=v.id;
RETURN jsonb_build_object('ok',true,'phone',v.phone);
END $$;
CREATE FUNCTION public.apply_verified_phone(p_user uuid,p_id uuid,p_phone text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v public.phone_verifications;
BEGIN
SELECT * INTO v FROM public.phone_verifications WHERE id=p_id AND scope='change' AND subject=p_user::text FOR UPDATE;
IF NOT FOUND OR v.verified_at IS NULL OR v.consumed_at IS NOT NULL OR v.expires_at<=now() OR v.phone<>p_phone THEN RAISE EXCEPTION 'Vérifiez le nouveau numéro par SMS avant de l’enregistrer.'; END IF;
UPDATE public.profiles SET phone=v.phone,phone_verified_at=now(),phone_verification_required=false WHERE id=p_user;
IF NOT FOUND THEN RAISE EXCEPTION 'Compte indisponible'; END IF;
UPDATE public.phone_verifications SET consumed_at=now() WHERE id=v.id;
RETURN jsonb_build_object('ok',true);
END $$;
CREATE FUNCTION public.protect_verified_phone() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
IF current_user NOT IN ('service_role','postgres','supabase_admin') AND (NEW.phone IS DISTINCT FROM OLD.phone OR NEW.phone_verified_at IS DISTINCT FROM OLD.phone_verified_at OR NEW.phone_verification_required IS DISTINCT FROM OLD.phone_verification_required) THEN RAISE EXCEPTION 'Vérifiez le nouveau numéro par SMS avant de l’enregistrer.'; END IF;
RETURN NEW;
END $$;
CREATE TRIGGER protect_verified_phone BEFORE UPDATE OF phone,phone_verified_at,phone_verification_required ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.protect_verified_phone();
CREATE FUNCTION public.initialize_verified_phone() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE meta jsonb; email_address text; v public.phone_verifications;
BEGIN
SELECT raw_user_meta_data,email INTO meta,email_address FROM auth.users WHERE id=NEW.id;
NEW.phone_verified_at:=NULL; NEW.phone_verification_required:=true;
IF coalesce(meta->>'phoneVerificationId','') ~ '^[0-9a-f-]{36}$' THEN
SELECT * INTO v FROM public.phone_verifications WHERE id=(meta->>'phoneVerificationId')::uuid AND scope='signup' AND subject=lower(trim(email_address)) FOR UPDATE;
IF FOUND AND v.verified_at IS NOT NULL AND v.consumed_at IS NULL AND v.expires_at>now() AND v.phone=meta->>'verifiedPhone' THEN
NEW.phone:=v.phone; NEW.phone_verified_at:=now(); NEW.phone_verification_required:=false;
UPDATE public.phone_verifications SET consumed_at=now() WHERE id=v.id;
END IF;
END IF;
RETURN NEW;
END $$;
CREATE TRIGGER initialize_verified_phone BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.initialize_verified_phone();
REVOKE ALL ON FUNCTION public.reserve_phone_sms(uuid,text,text,text,text,text),public.check_phone_sms(uuid,text,text,text),public.apply_verified_phone(uuid,uuid,text),public.initialize_verified_phone(),public.protect_verified_phone() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_phone_sms(uuid,text,text,text,text,text),public.check_phone_sms(uuid,text,text,text),public.apply_verified_phone(uuid,uuid,text) TO service_role;