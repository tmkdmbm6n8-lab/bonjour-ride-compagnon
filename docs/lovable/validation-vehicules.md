# Texte à envoyer à Lovable — validation des véhicules de flotte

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

5. **Stockage** : crée le bucket `vehicle-photos`, public en lecture, 5 Mo par fichier, type `image/jpeg` seulement. N’ajoute aucune règle d’écriture, de modification, de suppression ou de liste pour `anon` ou `authenticated` : seuls le serveur (`service_role`) et ses liens d’envoi signés écrivent.

Vérifie avec des données annulées ensuite : un ajout est `pending` ; un chauffeur ne peut pas le choisir ; après `approved` il peut ; écrire `plate` le remet en `pending` ; écrire ensemble `model`, `specs`, `photos` et `status = 'approved'` le laisse `approved`. Indique ce qui a été appliqué.
