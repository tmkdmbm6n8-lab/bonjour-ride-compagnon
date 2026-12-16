Bonjour Lovable,

Le dispatch fait trop de lectures dans la base à chaque décision. Je veux que la base prépare tout en une seule requête. Merci de faire uniquement la partie base de données ci-dessous. **Ne modifie pas `src/lib/vtc.server.js` ni les autres fichiers du dispatch** : quelqu'un d'autre s'en occupe et branchera la fonction.

1. Table de compteurs du jour

Crée la table `public.driver_day_stats` :
- `driver_id uuid not null` (références `auth.users`, suppression en cascade)
- `day date not null` (jour de Paris, Europe/Paris)
- `earnings numeric not null default 0`
- `declines integer not null default 0`
- `updated_at timestamptz not null default now()`
- clé primaire `(driver_id, day)`

RLS activée, aucune politique publique : seul le service role y accède.

Ajoute un trigger `AFTER INSERT OR UPDATE` sur `public.rides` qui :
- quand `status` devient `completed` (et ne l'était pas avant), que `is_test` vaut false et que `driver_id` n'est pas null : ajoute `(fare->>'driverEarnings')::numeric` à `earnings` pour `(driver_id, jour de Paris de completed_at)` ;
- pour chaque identifiant présent dans `NEW.declined` mais absent de `OLD.declined` (ou de tous si INSERT) : ajoute 1 à `declines` pour `(cet identifiant, jour de Paris de now())`.

Utilise `insert ... on conflict (driver_id, day) do update`. Le trigger doit rester très léger.

Remplis la table une fois pour aujourd'hui, à partir des courses existantes.

2. Fonction `public.dispatch_pool_snapshot()`

`returns jsonb`, `language sql` ou `plpgsql`, `stable`, `security definer`, `set search_path = public`. Exécution réservée au service role : `revoke` pour public, anon et authenticated.

Elle renvoie un seul objet :

```json
{
  "drivers": [ ... ],
  "active": [ ... ],
  "held": [ ... ],
  "chained_settings": { ... } ou null
}
```

- `drivers` : tous les chauffeurs `is_online = true` et `is_approved = true`, avec les colonnes `id, user_id, is_online, is_approved, is_priority, location, vehicle, vehicle_class, accepts_classes, trip_prefs, cash_debt_exempt, documents_override, updated_at`, plus :
  - `load_test` : true si `user_id` est dans `load_test_accounts`, sinon false ;
  - `earned_today` : `driver_day_stats.earnings` du jour de Paris (0 sinon) ;
  - `declines_today` : `driver_day_stats.declines` du jour de Paris (0 sinon) ;
  - `online_seconds_today` : `(stats->'onlineTime'->'days'->>jour)::numeric` (0 sinon), le jour au format `YYYY-MM-DD` de Paris ;
  - `destination_mode` : `{ "activation_id", "target" }` depuis `driver_destination_modes` si `activation_id` n'est pas null, sinon null.
- `active` : les courses dont `status` est `searching`, `accepted`, `arrived`, `in_progress` ou `queued`, avec seulement `id, driver_id, rider_id, status, dropoff, live_route, is_test`.
- `held` : les courses `status = 'searching'` et `dispatch_phase` dans (`priority`, `nearest`, `private`, `destination`), avec `id, offer_driver_id, offer_expires_at, dispatch_phase, dispatch_windows, pickup`, plus `earn` = `fare->'driverEarnings'` et `dur` = `route->'durationSeconds'`. Ne renvoie ni `fare` ni `route` en entier.
- `chained_settings` : la ligne `id = 1` de `chained_ride_settings` en JSON, ou null.

3. Index

S'ils n'existent pas déjà :
- `rides (status)` partiel `where status in ('searching','accepted','arrived','in_progress','queued')` ;
- `rides (driver_id, status)` ;
- `rides (rider_id, status)` ;
- `rides (offer_driver_id) where status = 'searching'` ;
- `rides (created_at)` et `rides (completed_at)` ;
- `drivers (is_online, is_approved)`.

4. Nettoyage des courses du test de charge

Supprime les courses `load_test = true` dont le statut est final (`completed`, `cancelled`, `no_drivers`, `expired` et autres statuts terminés), avec leurs lignes liées, dans le bon ordre ou par cascade. Ne touche à **aucune** course où `load_test` n'est pas true.

5. Deux fonctions de lecture groupée

Mêmes règles que `dispatch_pool_snapshot` : `returns jsonb`, `stable`, `security definer`, `search_path = public`, exécution réservée au service role.

a) `public.driver_ping_context(p_driver uuid)` renvoie :
- `driver` : `is_online, location, stats` de `drivers` où `user_id = p_driver` ;
- `ongoing` : les courses où `driver_id = p_driver` et `status` est `searching`, `accepted`, `arrived`, `in_progress` ou `queued`, avec seulement `id, rider_id, status`.

b) `public.driver_offer_context(p_driver uuid, p_load_test boolean, p_ride uuid default null)` renvoie :
- `driver` : la ligne complète de `drivers` où `user_id = p_driver` ;
- `passenger_ride` : true s'il existe une course où `rider_id = p_driver` dans l'un des 5 statuts ci-dessus ;
- `turn_rides` : les courses complètes `status = 'searching'`, avec `load_test = true` si `p_load_test` est true, sinon `is_test = false`. Si `p_ride` est donné, seulement `id = p_ride` ; sinon celles où `dispatch_windows->'offers' ? p_driver::text` ou `offer_driver_id = p_driver`. 20 au maximum.

Ajoute aussi l'index GIN `rides using gin ((dispatch_windows->'offers')) where status = 'searching'`.

Quand c'est fait, donne-moi :
- le résultat de `select jsonb_array_length(dispatch_pool_snapshot()->'drivers')` ;
- le temps d'exécution de chacune des trois fonctions.
