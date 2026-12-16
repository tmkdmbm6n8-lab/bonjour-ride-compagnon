Bonjour Lovable,

Deux fonctions de lecture groupée de plus, mêmes règles que `driver_ping_context` : `returns jsonb`, `stable`, `security definer`, `set search_path = public`, exécution réservée au service role (revoke pour public, anon, authenticated). Ne modifie pas `src/lib/vtc.server.js`.

1. `public.request_context(p_user uuid)` renvoie :
- `roles` : tableau des rôles de `user_roles` où `user_id = p_user`, par exemple `["driver"]` (tableau vide s'il n'y en a pas) ;
- `profile` : la ligne complète de `profiles` où `id = p_user`, ou null.

2. `public.ride_driver_card(p_driver uuid)` renvoie :
- `profile` : la ligne complète de `profiles` où `id = p_driver` ;
- `driver` : la ligne complète de `drivers` où `user_id = p_driver`.

Index si absent : `user_roles (user_id)`.

Quand c'est fait, donne-moi le temps de chaque fonction.
