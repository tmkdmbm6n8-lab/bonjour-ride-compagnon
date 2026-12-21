# Texte à coller dans Lovable — véhicules de flotte et veille réglementaire

Copiez tout le bloc ci-dessous dans le chat Lovable.

---

Modifie uniquement la base de données et les secrets. Ne modifie aucun fichier du site ni des applications : le code est déjà prêt.

1. **Véhicules** : ajoute la colonne `specs jsonb` (nullable) à `public.sd_fleet_vehicles`. Dans la fonction `public.sd_fleet`, ajoute `'specs', v.specs` à chaque objet de la liste `vehicles`. Garde tout le reste de la fonction à l’identique.

2. **Contrôle des normes** : dans `public.sd_fleet`, l’action `vehicle` ne doit plus être appelable directement par un navigateur sans contrôle. Crée un déclencheur `before insert or update of specs` sur `public.sd_fleet_vehicles` qui refuse, quand `specs` n’est pas nul, un véhicule hors normes VTC :
   - `seats` entre 4 et 9 ;
   - pour `energy` = 'Essence' ou 'Diesel' seulement : `firstRegistration` de moins de 7 ans, `doors` >= 4, `length` >= 4.5, `width` >= 1.7, `power` >= 84.
   Un véhicule dont `specs` est nul (ajouté avant ce changement, ou ajouté sans passer par le serveur) ne doit pas pouvoir être choisi par un chauffeur : l’action `claim` répond « Caractéristiques du véhicule à compléter par le gérant ». Ne libère pas les véhicules déjà attribués.

3. **Veille réglementaire** : crée la table `public.vtc_regulation_checks` avec `id text primary key`, `checked_at timestamptz`, `changed_at timestamptz`, `reviewed_at timestamptz`, `ok boolean`, `error text`, `hash text`, `sentences jsonb`, `added jsonb`, `removed jsonb`. RLS activée, `revoke all` pour `anon` et `authenticated`, accès complet pour `service_role`.

4. **Tâche planifiée** : le 1er de chaque mois à 06:00 UTC (`0 6 1 * *`), appel POST de `/api/public/jobs/vtc-regulations`, avec la même authentification que les autres tâches planifiées (`LOVABLE_CRON_SECRET`).

5. **Secrets à demander au propriétaire, sans les écrire dans le code** :
   - `RESEND_API_KEY` et `SERVICE_MAIL_FROM` (expéditeur vérifié, par exemple `StrasDrive <notifications@strasdrive.fr>`), pour les e-mails d’invitation et de veille ;
   - `PLATE_API_TOKEN` (compte apiplaqueimmatriculation.com), pour remplir la fiche d’un véhicule à partir de sa plaque.

Indique-moi ce qui a été appliqué et quels secrets existent déjà, sans afficher leur valeur.

---
