# Courses enchaînées — intégration et validation

Date : 8 décembre 2026

## État de sécurité

La fonctionnalité est **désactivée par défaut** dans `chained_ride_settings`, avec `test_only = true` et aucun chauffeur autorisé. Le schéma est appliqué, mais aucune offre enchaînée ne sera présentée tant qu’un administrateur ne l’aura pas activée et n’aura pas choisi les chauffeurs de test.

Le statut `queued` est une réservation, jamais une seconde course active. L’index `one_active_driver` n’a pas été modifié. Les fonctions de réservation, promotion et libération sont réservées au rôle serveur.

## Travail n°6 — Catégorie 4

### 1. Affichage « Course en cours »

Le serveur accepte une offre enchaînée uniquement pour un chauffeur en `in_progress`, éligible et autorisé. Il calcule le temps restant avant la dépose et l’approche après cette dépose. L’interface conserve la course actuelle visible et affiche la nouvelle offre comme « Prochaine course ».

### 2. Critères d’éligibilité

Les règles existantes `vtc-next-ride.js` sont connectées au dispatch : trajet en cours non test, temps restant limité, itinéraire Google Routes avec trafic récent et sans approximation, approche après dépose limitée, gamme et préférences respectées. Le temps cumulé classe les chauffeurs libres et enchaînés ensemble.

### 3. Réservation atomique

`reserve_chained_ride` verrouille le chauffeur et la course courante, revérifie l’offre, son expiration, l’éligibilité et l’absence d’une autre réservation. Un seul chauffeur peut réserver une course ; un chauffeur ne peut réserver qu’une seule course suivante ; un passager ne peut avoir qu’une seule réservation. Aucune double réservation n’est autorisée.

### 4. Information du passager

La course réservée est visible en statut `queued` avec une estimation d’attente et l’explication que le chauffeur termine sa course précédente. Le contact direct est masqué tant que la réservation n’est pas promue. Aucune adresse, conversation, donnée de paiement ou identifiant de la course précédente n’est exposé au nouveau passager.

### 5. Promotion à la clôture

Après le règlement normal de la course courante, `promote_chained_ride` passe atomiquement la réservation à `accepted`, affecte le chauffeur et envoie les notifications ordinaires. Les coordonnées sont alors recalculées depuis la position réelle. Le chauffeur continue avec son PIN et le paiement existants.

### 6. Échecs et interruptions

La fonction SQL `promote_chained_ride` n’accepte qu’une course courante réellement terminée ou annulée. Le code serveur libère une réservation si la promotion est impossible, puis relance le dispatch. La politique de retard est configurée dans l’administration mais **aucune réattribution automatique pour retard n’est appliquée** avant validation métier.

### 7. Règles commerciales

Les tarifs, paiements, annulations, évaluation et économie ARPE restent ceux du pipeline existant. Une réservation annulée par son passager est clôturée et son empreinte carte est libérée. Une réattribution conserve la même course et son autorisation carte, sans nouveau paiement. Les courses en espèces suivent les règles existantes. Les seuils dispatch 10 s / 3 s / 13 s et la phase privée de 45 s sont inchangés.

### 8. Administration

La page `/admin/chained-rides` permet l’activation/désactivation, la limitation aux chauffeurs autorisés, les seuils et les statistiques techniques. La désactivation libère immédiatement toutes les réservations et relance leur recherche. Le journal ne contient aucune adresse, conversation ou donnée de paiement. La politique de confidentialité documente le nouveau traitement et sa conservation technique de trois ans.

## Fichiers principaux

- `src/lib/chained-rides.js` : réglages, assainissement et projection publique minimale.
- `src/lib/chained-rides.server.js` : éligibilité, itinéraires Google, cache, offres et administration.
- `src/lib/vtc-next-ride.js`, `src/lib/vtc-dispatch.js`, `src/lib/vtc.server.js` : dispatch, acceptation, clôture, annulation et reprise.
- `drizzle/migrations/0028_chained_rides_atomic_reservations.sql`, `0029_allow_queued_chained_ride_status.sql`, `0030_purge_chained_ride_technical_data.sql` : stockage, contraintes et fonctions SQL.
- `DriverIncomingOffer.jsx`, `DriverNextRideCard.jsx`, dashboards chauffeur/passager, sockets et hooks : interfaces et actualisation.
- `vtc-push.js`, `vtc-push.server.js` : notifications « Prochaine course ».
- `_authenticated.admin.chained-rides.jsx`, `AdminLayout.jsx` : administration.
- `privacy.jsx`, `legal.js`, `docs/conformite/lovable-courses-enchainees.md` : textes et documentation.

## Vérifications réellement exécutées

- **94 tests ciblés réussis** : dispatch, fenêtres de tir, offres, notifications, règles d’enchaînement, carte et espèces.
- **9 contrôles SQL supplémentaires réussis** dans des transactions annulées : réservation, double réservation chauffeur, double réservation passager, concurrence entre chauffeurs, expiration, promotion bloquée avant clôture, promotion après clôture, impossibilité de promouvoir deux fois et conservation de `one_active_driver`.
- **8 tests SQL existants du dispatch réussis**, sans écriture durable.
- Page admin ouverte avec un compte jetable : état `DÉSACTIVÉE`, seuils et chauffeurs visibles, aucune erreur JavaScript.
- Enregistrement admin réel testé sans activation : confirmation visible, réglages relus avec `enabled = false`, `test_only = true`, liste d’autorisations vide.
- Aucun enregistrement de réservation réel créé ; les essais SQL ont été annulés. Le rôle admin temporaire du compte jetable a été retiré.
- Builds de l’aperçu signalés `build OK` ; `git diff --check` réussi.

### Non-régression complète

La suite complète donne **695 tests réussis**, 8 échecs et une suite non chargée, hors périmètre des fichiers fonctionnels modifiés : simulation `useSearchParams` absente dans `driver-tabs-ui`, méthode SVG `getTotalLength` absente dans `native-startup`, et chargement du worker MapLibre refusé dans `app-routing`. Ces erreurs ne sont pas présentées comme réussies.

Le contrôle `npm run check:pricing` reste en échec sur `src/lib/vtc-routing.js`, fichier non modifié par cette intégration. La baseline n’a pas été régénérée.

## Limites et activation manuelle

- Aucun parcours complet avec deux vrais téléphones, paiement réel ou notification physique n’a été exécuté.
- Les tests automatiques ne remplacent pas la validation TestFlight/Android des notifications et de la reprise après interruption.
- Le déclenchement à +3 secondes hors ligne reste au mieux effort via les relais existants ; il n’est pas garanti sans planificateur externe.

Pour le premier essai après publication : ouvrir `/admin/chained-rides`, cocher uniquement les chauffeurs de test, enregistrer les autorisations, conserver la limitation aux chauffeurs de test, puis activer la fonctionnalité. En cas de problème, le bouton de désactivation remet immédiatement les réservations en recherche.
