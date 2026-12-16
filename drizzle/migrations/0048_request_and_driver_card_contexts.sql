CREATE INDEX IF NOT EXISTS user_roles_user_id_idx ON public.user_roles (user_id);

CREATE OR REPLACE FUNCTION public.request_context(p_user uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'roles', coalesce((
      SELECT jsonb_agg(ur.role ORDER BY ur.role)
      FROM public.user_roles ur
      WHERE ur.user_id = p_user
    ), '[]'::jsonb),
    'profile', (SELECT to_jsonb(p) FROM public.profiles p WHERE p.id = p_user)
  )
$$;

CREATE OR REPLACE FUNCTION public.ride_driver_card(p_driver uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'profile', (SELECT to_jsonb(p) FROM public.profiles p WHERE p.id = p_driver),
    'driver', (SELECT to_jsonb(d) FROM public.drivers d WHERE d.user_id = p_driver)
  )
$$;

REVOKE ALL ON FUNCTION public.request_context(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ride_driver_card(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_context(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.ride_driver_card(uuid) TO service_role;