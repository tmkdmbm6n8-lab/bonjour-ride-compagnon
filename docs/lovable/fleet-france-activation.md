# Texte à coller dans Lovable — compléments Flotte (France)

Copiez tout le bloc ci-dessous dans le chat Lovable.

---

Ajoute ces éléments à la base pour l’espace Flotte de StrasDrive. Ne modifie pas les fonctions existantes `sd_fleet`, `sd_fleet_desk` et `sd_review_fleet_file`, sauf l’ajout de nouvelles actions indiqué en 5. Aucune table ne doit être lisible directement par `anon` ou `authenticated` : tout passe par des fonctions `security definer` avec `set search_path = ''`, comme les tables `sd_fleet_*` actuelles (RLS activée, `revoke all`).

1. **Fiche société** : colonnes nullable sur `public.sd_fleets` :
   - `siret text` (14 chiffres) ;
   - `vat_number text` (TVA intracommunautaire, format FR + 11 caractères) ;
   - `address text` ;
   - `evtc_number text` (numéro d’inscription au registre des exploitants VTC) ;
   - `contact_phone text` ;
   - `billing_email text`.

   Le gérant les modifie avec une nouvelle action `company` de `sd_fleet_desk`. Contrôles côté SQL : SIRET de 14 chiffres, TVA au format `^FR[0-9A-Z]{2}[0-9]{9}$`, texte de 200 caractères au plus.

2. **Fiche véhicule** : colonnes nullable sur `public.sd_fleet_vehicles` :
   - `first_registration date` ;
   - `energy text`, avec un contrôle sur 'Essence', 'Diesel', 'Hybride', 'Hybride rechargeable', 'Électrique' ;
   - `seats smallint`, entre 4 et 9 ;
   - `color text`.

   Ajoute à la vue `view` de `sd_fleet` un indicateur `vtc_age_ok`, faux si le véhicule a plus de 7 ans depuis `first_registration`. Les véhicules hybrides et électriques sont exemptés de cette limite.

3. **Documents des véhicules** : nouvelle table `public.sd_fleet_vehicle_files` avec les colonnes :
   - `vehicle_id uuid` (références `sd_fleet_vehicles`, suppression en cascade) ;
   - `fleet_id uuid` ;
   - `kind text`, avec un contrôle sur 'Carte grise', 'Assurance du véhicule', 'Contrôle technique', 'Vignette VTC', 'Certificat Crit’Air' ;
   - `filename text` ;
   - `content bytea`, PDF de 2 Mo au plus, en vérifiant l’en-tête `%PDF` ;
   - `expiry date` ;
   - `review text`, valeur par défaut 'En attente', avec un contrôle sur 'En attente', 'Validé', 'Refusé' ;
   - `reason text` ;
   - `submitted_at timestamptz` ;
   - clé primaire `(vehicle_id, kind)`.

   Ajoute les actions `vehicle_upload`, `vehicle_files` et `vehicle_download` à `sd_fleet_desk`, réservées au gérant de la flotte du véhicule. L’action `list` de `sd_review_fleet_file`, réservée à l’administration, doit aussi renvoyer ces documents, et les actions `Valider` et `Refuser` doivent fonctionner dessus avec un message `sd_fleet_news`.

4. **Conformité des chauffeurs** (lecture seule) : nouvelle action `drivers_compliance` de `sd_fleet_desk`.
   - Pour chaque chauffeur accepté de la flotte, elle renvoie depuis `public.driver_documents` seulement `doc_type`, `status` et `valid_until`. Jamais le fichier ni son chemin.
   - Elle renvoie aussi `drivers.is_approved`, afin que le gérant voie les cartes VTC, permis et assurances expirés ou manquants.

5. **Messages du gérant vers ses chauffeurs** : nouvelle table `public.sd_fleet_messages` avec les colonnes :
   - `id bigint generated always as identity primary key` ;
   - `fleet_id uuid` ;
   - `driver_id uuid`, nullable : vide signifie tous les chauffeurs de la flotte ;
   - `body text`, 1000 caractères au plus ;
   - `created_at timestamptz` ;
   - `read_by jsonb` par défaut `'[]'`.

   Actions :
   - `send` de `sd_fleet_desk`, pour le gérant ;
   - `inbox` et `read_message` de `sd_fleet`, pour le chauffeur membre.

   Limite à 30 envois par heure et par flotte.

6. **Relevés mensuels figés** : nouvelle table `public.sd_fleet_statements` avec les colonnes :
   - `fleet_id uuid` ;
   - `month date`, premier jour du mois ;
   - `rows jsonb`, la sortie de l’action `report` pour ce mois ;
   - `gross numeric`, `net numeric`, `vat numeric` (le prix TTC divisé par 11, TVA transport de personnes 10 %) ;
   - `created_at timestamptz` ;
   - clé primaire `(fleet_id, month)`.

   Crée une tâche planifiée le 1er du mois à 03:00, heure de Paris, qui fige le mois précédent pour chaque flotte. Ajoute une action `statements` de `sd_fleet_desk` qui liste ces relevés pour le gérant.

7. **Purge** : ajoute à `purge_expired_personal_data` la suppression des messages de flotte de plus de 12 mois et des documents de véhicules retirés depuis plus de 3 ans. Mets à jour en même temps les pages `/privacy` et `/terms`.

Une fois fait, indique-moi les noms exacts des nouvelles actions pour que l’interface (site et applications) soit branchée dessus.

---
