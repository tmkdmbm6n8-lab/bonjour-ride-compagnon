# Texte à envoyer à Lovable — validation des véhicules et appels vocaux

Modifie uniquement la base de données et le stockage. Ne modifie aucun fichier du site ni des applications : le code est déjà prêt sur `main`.

1. **Colonnes** sur `public.sd_fleet_vehicles` :
   - `status text not null default 'pending'` avec `check (status in ('pending','approved','refused'))` ;
   - `reason text not null default ''` ;
   - `photos jsonb not null default '[]'` ;
   - `submitted_at timestamptz not null default now()` ;
   - `reviewed_at timestamptz`.
   Les véhicules existants passent en `pending`. Ne libère aucun véhicule déjà attribué à un chauffeur.

2. **Remise en vérification** : déclencheur `before insert or update of plate` sur cette table. Il met toujours `status = 'pending'`, `reason = ''`, `reviewed_at = null`, `submitted_at = now()`, même si la plaque n’a pas changé. Il ne vide ni `photos`, ni `model`, ni `specs`. Il ne doit pas se déclencher quand seuls `model`, `specs`, `status`, `reason`, `photos`, `reviewed_at` ou `driver_id` sont écrits : l’administrateur remplit la fiche et valide dans la même écriture. Garde le déclencheur de contrôle des normes VTC existant. À l’ajout, `model` est une chaîne vide et `specs` est nul : c’est normal.

3. **Attribution interdite sans validation** : déclencheur `before update of driver_id` : si `new.driver_id` n’est pas nul, a changé, et que `status <> 'approved'`, lève l’erreur « Ce véhicule est en cours de vérification par StrasDrive ». Libérer un véhicule reste toujours possible.

4. **Fonction `public.sd_fleet`** : ajoute `'status', v.status, 'reason', v.reason, 'photos', v.photos` à chaque objet de la liste `vehicles`. Garde tout le reste à l’identique.

5. **Stockage** : crée le bucket `vehicle-photos`, privé (photos lues par liens signés du serveur), 5 Mo par fichier, type `image/jpeg` seulement. N’ajoute aucune règle d’écriture, de modification, de suppression ou de liste pour `anon` ou `authenticated` : seuls le serveur (`service_role`) et ses liens d’envoi signés écrivent.

6. **Véhicules des chauffeurs** : crée `public.driver_vehicle_requests` : `user_id uuid primary key references auth.users on delete cascade`, `plate text not null`, `status text not null default 'pending' check (status in ('pending','approved','refused'))`, `reason text not null default ''`, `model text not null default ''`, `specs jsonb`, `photos jsonb not null default '[]'`, `submitted_at timestamptz not null default now()`, `reviewed_at timestamptz`. RLS activée sans politique, `revoke all` pour `anon` et `authenticated`, accès complet pour `service_role`.
   Retire aussi le droit `UPDATE (vehicle)` sur `public.drivers` à `authenticated` : seul le serveur change désormais le véhicule. Garde ses droits sur `location`, `is_online` et `updated_at`. Ne modifie aucun véhicule existant.

7. **Appels vocaux** : crée `public.ride_calls` : `id uuid primary key default gen_random_uuid()`, `ride_id uuid not null references public.rides on delete cascade`, `caller_id uuid not null references auth.users on delete cascade`, `callee_id uuid not null references auth.users on delete cascade`, `status text not null default 'ringing' check (status in ('ringing','active','ended','missed','declined'))`, `offer text`, `answer text`, `created_at timestamptz not null default now()`, `answered_at timestamptz`, `ended_at timestamptz`. Index unique partiel sur `(ride_id)` where `status in ('ringing','active')`. RLS activée sans politique, `revoke all` pour `anon` et `authenticated`, accès complet pour `service_role`.
   Ajoute à la purge quotidienne existante la suppression des lignes de plus de 14 jours.

   Crée aussi `public.call_devices` (téléphones qui peuvent sonner) : `token text primary key`, `user_id uuid not null references auth.users on delete cascade`, `platform text not null check (platform in ('ios','android'))`, `updated_at timestamptz not null default now()`. Index sur `user_id`. Mêmes droits : `service_role` seulement.

8. **Secrets à prévoir, sans les écrire dans le code** : `CLOUDFLARE_TURN_KEY_ID` et `CLOUDFLARE_TURN_API_TOKEN` (relais des appels). Le propriétaire les remplira ; sans eux, les appels directs marchent quand même.

Vérifie avec des données annulées ensuite : un ajout est `pending` ; un chauffeur ne peut pas le choisir ; après `approved` il peut ; écrire `plate` le remet en `pending` ; écrire ensemble `model`, `specs`, `photos` et `status = 'approved'` le laisse `approved`. Indique ce qui a été appliqué.
