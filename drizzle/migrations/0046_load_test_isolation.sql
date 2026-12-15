CREATE TABLE public.load_test_accounts (
  user_id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('driver','rider')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.load_test_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.load_test_accounts FROM anon, authenticated;
GRANT ALL ON public.load_test_accounts TO service_role;
COMMENT ON TABLE public.load_test_accounts IS 'Load-test accounts kept apart from real riders and drivers; service role only.';

ALTER TABLE public.rides ADD COLUMN load_test boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.rides.load_test IS 'Booked by a load-test account: is_test money rules, dispatched only among load-test drivers.';

INSERT INTO public.load_test_accounts (user_id, kind)
SELECT id, CASE WHEN email LIKE 'chauffeur%' THEN 'driver' ELSE 'rider' END
FROM auth.users
WHERE email ~ '^(chauffeur|client)[0-9]{3}@test\.strasdrive\.fr$'
  AND raw_user_meta_data->>'loadTest' = 'true'
ON CONFLICT DO NOTHING;