# StrasDrive — Annulations et suspicion de fraude : rapport d’implémentation

9 décembre 2026. **Implémentation partielle, non activée : ne pas annoncer 100 %.**

## État et résultats réellement obtenus

- Ajout de règles serveur, opérations SQL verrouillées, confirmation du montant, compensation unique, exclusion chauffeur, deux suivis antifraude, page admin, notifications durables, recalcul ETA partagé et textes juridiques préparés.
- Tous les interrupteurs et live_authorized restent faux. Aucun paiement réel, aucune course réelle perturbée ; toutes les écritures des tests SQL ont été annulées.
- Suite finale : **779 réussis, 8 échecs préexistants, 18 ignorés (805 tests)**. Échecs dans driver-tabs-ui (useSearchParams), native-startup (getTotalLength) et app-routing (worker MapLibre). Test passager introduit corrigé, 7/7 passent.
- Validation ciblée : **166 tests réussis**, comprenant 71 règles nouvelles, 11 simulations Stripe et 8 lectures Cloud réelles ; ces résultats se recoupent avec la suite globale et ne s’additionnent pas.
- Stripe sandbox réel, deux scénarios : autorisation 40 € ; capture 7,27 € ; reste capturable 0 ; reprise sans nouveau débit ; remboursement 7,27 € réussi. Autorisation gratuite 12 € libérée avec reçu 0. Cartes fictives uniquement.
- SQL réel en transactions annulées : préparation/reprise même identifiant, absence 12 km/40 € = 20 € dont 18 € chauffeur, crédit unique, frontières 179/180 secondes, refus d’ancien montant, compensation et notification uniques, exclusion SQL, double réservation/utilisation refusées, seuils avant/après avertissement, surveillance 3/4 événements, 100 courses mixtes et seuil strictement supérieur à 10 %, décisions admin journalisées et revenus préservés.
- Navigateur connecté admin : cinq interrupteurs éteints, finances verrouillées ; sans connexion, /login. 390×844 sans débordement horizontal, aucune erreur JavaScript. Parcours de dossier non vide non exécuté.
- Compilation automatique : dernière observation build OK. Lint nouveaux JS/TS couverts réussi ; JSX ignoré par configuration existante. TypeScript séparé non exécuté. check:pricing échoue toujours sur vtc-routing.js, préexistant ; aucune empreinte rafraîchie.

## Règles chiffrées

Recherche et queued gratuits ; acceptation effective : gratuit avant 180 s, 727 centimes à partir de 180 s. Anomalie prouvée : gratuité sans annulation automatique. Immobilité >300 s, chaîne GPS avec écarts ≤30 s, positions dans 60 m et hors zone de 150 m. Détour validé par vous : >500 m pendant 180 s. Éloignement : >200 m après sept minutes, seuil antérieur ; retard seul insuffisant.

Attente : 120 s gratuites, 300 s suivantes à 72/98 centimes par minute. Absence à 420 s ; trajet client ≥10 km = 50 %. 40 € →20 €, 100 €→50 €, sans plafond ajouté. Commission enregistrée conservée.

Compensation : 10 % après annulation gratuite confirmée pour anomalie, pas avant ; chauffeur responsable exclu de la seule course concernée, SQL inclus. Gold utilise la base initiale. Exemple remise sur 40 € : passager 36 €, chauffeur 36 €, commission 4 €, coût promotionnel 4 €. Avec attente Go cinq minutes : passager 39,60 €, base 43,60 €, commission 4,36 €, chauffeur 39,24 €.

Commissions potentielles : client après arrivée, ≥5 €, avertissement à50 €, dossier après50 € supplémentaires. Espèces : quatre annulations/jour Paris surveillance silencieuse ; avertissement seulement ≥100 courses totales et ratio espèces >10 %. Jamais suspension automatique.

## Architecture et sécurité

Nouvelles tables : cancellation_settings, driver_ride_facts, ride_approach_anomalies, ride_approach_samples, cancellation_operations, rider_compensations, driver_fraud_cases, driver_fraud_decisions, cancellation_notifications, driver_fraud_lifetime_totals, ride_compensation_funding, ride_approach_anomaly_history. GRANT service_role uniquement et RLS activée. Fonctions sensibles non accessibles à anon/authenticated. Rôle admin vérifié par le circuit existant et par RPC de décision.

Colonnes : rides.compensation_id, rides.cancellation_v2, chained_ride_offers.eta_refresh_at, ride_approach_samples.baseline_route. Migrations appliquées 0031 à0039. Contraintes de course active/réservée préservées. Unicité par opération, compensation source, événement notification et financement.

Carte : capture partielle ou remboursement d’un paiement déjà encaissé ; complément avec clé stable si montant autorisé insuffisant. Confirmation bancaire avant crédit chauffeur ; ambiguïté = traitement/reprise. Réconciliation du crédit interne prépayé séparée, jamais dette fictive. Fin de course autorisée et compensation ont des RPC distinctes préservant les revenus.

Admin : /admin/fraud, notes, examen, classement, suspensions manuelles et réactivation sous contrôle documentaire. Dossier scellé non modifié ; opération financière consultable séparément. Revenus affichent les dédommagements distinctement.

Reprises branchées sur /api/public/jobs/withdrawal-notifications déjà programmé toutes les cinq minutes. Route de reprise dédiée préparée, sans nouveau calendrier. Purge nocturne existante à03:15 UTC appelle purge_cancellation_data. Aucun service payant ajouté. Publication nécessaire avant que le code des tâches publié reçoive ces changements.

## Limites et travail restant

1. Parcours connecté complet passager/chauffeur, depuis réservation jusqu’à annulation puis utilisation de la remise : non exécuté ; SQL et Stripe testés séparément.
2. Webhook réel d’annulation/remboursement non testé ni raccordé spécifiquement ; reprises utilisent la lecture Stripe et une clé stable.
3. Compensation réservée lors d’un checkout abandonné : libération après expiration à compléter. Plusieurs compensations sont proposées chronologiquement une par course ; validation métier nécessaire.
4. Historique admin limité aux100 événements récents/dossier ; totaux complets séparés. Pagination des détails et actions dans un dossier non vide restent à compléter/vérifier.
5. ETA enchaînée : verrou de recalcul à45 s à la lecture de la réservation ; pas de garantie toutes applications fermées. GPS physique, changement de destination et interruption à vérifier.
6. Anomalie nécessite géométrie routière de référence disponible ; sans route, pas de preuve de détour. Alertes visibles dans l’app, APNs/FCM, iOS/Android et Live Activities non vérifiés physiquement. Livraison exactement une fois non garantie en réponse réseau ambiguë.
7. purge_cancellation_history existe pour ancien historique d’anomalies et financement ; raccordement nocturne spécifique reste à finaliser. Agrégation historique à3 ans : déduplication des réattributions à vérifier.
8. Les historiques antérieurs ont des auteurs inconnus et ne permettent pas de reconstruire les annulations chauffeur avant réattribution.
9. Validation juridique et autorisation financière explicite restent indispensables ; CGU présentent les nouvelles règles comme projet non en vigueur. Frais espèces, paiement préalable, indemnisation, remises et suspension nécessitent examen juridique.
10. Tests physiques et tests d’accès avec deux comptes connectés distincts non effectués. Aucun parcours réel ne doit être déclaré validé sur la seule lecture du code.

## Coûts et risques

Absence espèces : 40 € /10 %→18 € financés au chauffeur ;100 €→45 €. Sans plafond ajouté, exposition proportionnelle au prix. Compensation 10 % financée par StrasDrive sans réduire silencieusement le chauffeur. Risques : collusion, fausses positions, imprecision de route, doubles requêtes, erreurs de paiement. Verrous, unicité, contrôle GPS continu, exclusions et examen humain réduisent les risques, sans remplacer les essais réels.

## Fichiers

Créés : src/lib/cancellation-rules.js, cancellation.server.js, components/ride/CancellationPolicyNotice.jsx, routes/_authenticated.admin.fraud.jsx, routes/api/public/jobs/cancellation-reconciliation.ts et tests cancellation-rules, cancellation-payments, cancellation-database, cancellation-stripe-sandbox.
Modifiés : vtc.server.js, vtc-access.js, vtc-checkout.server.js, vtc-dispatch.js, chained-rides.server.js, driver-gold-fare.js, ride-waiting.js, admin-ride-record.server.js, AdminRideRecord.jsx, AdminLayout.jsx, useRiderRide.js, useDriverState.js, dashboards passager/chauffeur, revenus, terms.jsx, privacy.jsx, legal.js, withdrawal-notifications.ts, rider-booking-ui.test.tsx, src/lib/AGENTS.md, roadmap.md. Types, arbre de routes et métadonnées de migrations générés par outils. Aucun fichier supprimé.

## Scénarios individuels 1–106

Les preuves ci-dessous sont unitaires, SQL ou Stripe. « Partiellement vérifié » ne vaut pas parcours réel complet. Les résultats numériques précis des unitaires sont dans les assertions conservées. Les SQL ont été exécutés puis annulés, mais ne sont pas un scénario navigateur.

### 1. Annulation pendant la recherche.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation pendant la recherche.
- Observé : 0 centime, recherche même après une heure.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 2. Annulation à 2 minutes et 59 secondes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation à 2 minutes et 59 secondes.
- Observé : 0 centime à179 s.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 3. Annulation à exactement 3 minutes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation à exactement 3 minutes.
- Observé : 727 centimes à180 s.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 4. Annulation après 3 minutes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation après 3 minutes.
- Observé : 727 centimes à181 s.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 5. Fermeture et réouverture de l’application.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Fermeture et réouverture de l’application.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 6. Modification de l’heure du téléphone.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Modification de l’heure du téléphone.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 7. Retard de 10 minutes avec déplacement normal.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Retard de 10 minutes avec déplacement normal.
- Observé : 727 centimes à10 minutes normales.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 8. Retard de 45 minutes avec déplacement normal.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Retard de 45 minutes avec déplacement normal.
- Observé : 727 centimes à45 minutes normales.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 9. Détour anormal.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Détour anormal.
- Observé : détour501 m/180 s détecté ;500 m et170 s non détectés.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 10. Mauvaise direction.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Mauvaise direction.
- Observé : éloignement>200 m/420 s détecté.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 11. Éloignement anormal.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Éloignement anormal.
- Observé : même détection d’éloignement.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 12. Immobilisation inférieure à 5 minutes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Immobilisation inférieure à 5 minutes.
- Observé : 290 s non détectées.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 13. Immobilisation supérieure à 5 minutes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Immobilisation supérieure à 5 minutes.
- Observé : 310 s immobilité détectée.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 14. Perte du signal GPS.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Perte du signal GPS.
- Observé : GPS périmé et trou de réception non détectés.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 15. Attente normale après arrivée.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Attente normale après arrivée.
- Observé : arrived ne détecte aucune immobilité.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 16. Annulation gratuite après anomalie.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Annulation gratuite après anomalie.
- Observé : annulation anomalie0centime.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 17. Maintien de la course malgré une anomalie.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Maintien de la course malgré une anomalie.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 18. Première notification client sans mention des 10 %.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Première notification client sans mention des 10 %.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 19. Notification chauffeur.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Notification chauffeur.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 20. Deuxième notification uniquement après confirmation de l’annulation.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Deuxième notification uniquement après confirmation de l’annulation.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 21. Absence de réduction si le client conserve sa course.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Absence de réduction si le client conserve sa course.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 22. Attribution unique de la réduction.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Attribution unique de la réduction.
- Observé : compensation source unique.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 23. Cumul avec une autre réduction.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Cumul avec une autre réduction.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 24. Tentative de double utilisation.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Tentative de double utilisation.
- Observé : réservation et réutilisation refusées.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 25. Exclusion du chauffeur responsable dans chaque phase du dispatch.
- **Statut : Partiellement vérifié.**
- Méthode/données : Vitest phases + garde SQL.
- Attendu : Exclusion du chauffeur responsable dans chaque phase du dispatch.
- Observé : responsable refusé priority/nearest/broadcast/private/destination ; enchaînement pas bout en bout.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 26. Disponibilité normale des autres chauffeurs.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Disponibilité normale des autres chauffeurs.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 27. Absence de blocage permanent entre les deux utilisateurs.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Absence de blocage permanent entre les deux utilisateurs.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 28. Arrivée réelle au point de prise en charge.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Arrivée réelle au point de prise en charge.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 29. Tentative de fausse arrivée à distance.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Tentative de fausse arrivée à distance.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 30. Deux premières minutes gratuites.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Deux premières minutes gratuites.
- Observé : 120 s=0 centime.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 31. Cinq minutes payantes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Cinq minutes payantes.
- Observé : 420 s Go=360 centimes ;Comfort/XL490.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 32. Annulation pour absence avant sept minutes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation pour absence avant sept minutes.
- Observé : 419 s no-show refusé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 33. Annulation pour absence après sept minutes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation pour absence après sept minutes.
- Observé : 420 s no-show autorisé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 34. Trajet de 9,99 km.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Trajet de 9,99 km.
- Observé : 9990 m=727 centimes.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 35. Trajet de 10 km exactement.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Trajet de 10 km exactement.
- Observé : 10000 m=2000 centimes sur40 €.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 36. Trajet supérieur à 10 km.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Trajet supérieur à 10 km.
- Observé : 12000 m=2000 centimes.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 37. Calcul de 50 % sur une course à 40 €.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Calcul de 50 % sur une course à 40 €.
- Observé : 40 €→20 €.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 38. Calcul de 50 % sur une course à 100 €.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Calcul de 50 % sur une course à 100 €.
- Observé : 100 €→50 €.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 39. Conservation des commissions existantes.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Conservation des commissions existantes.
- Observé : Gold5 % de20 €=19 € chauffeur.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 40. Paiement par carte bancaire.
- **Statut : Partiellement vérifié.**
- Méthode/données : Stripe sandbox réel et simulations.
- Attendu : Paiement par carte bancaire.
- Observé : capture727 sur4000 et libération gratuites ; pas parcours complet connecté.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 41. Dédommagement financé par StrasDrive pour une course en espèces.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Dédommagement financé par StrasDrive pour une course en espèces.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 42. Échec de paiement bancaire.
- **Statut : Partiellement vérifié.**
- Méthode/données : Simulation Stripe.
- Attendu : Échec de paiement bancaire.
- Observé : échec rejeté ; vraie carte refusée non exécutée.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 43. Double requête de dédommagement.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Double requête de dédommagement.
- Observé : même opération et crédit unique.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 44. Vérification des écritures comptables.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Vérification des écritures comptables.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 45. Course en espèces de moins de 10 km.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Course en espèces de moins de 10 km.
- Observé : 9990 m espèces exclus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 46. Course en espèces de 10 km exactement.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Course en espèces de 10 km exactement.
- Observé : 10000 m espèces arrivé autorisé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 47. Course en espèces de plus de 10 km.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Course en espèces de plus de 10 km.
- Observé : 12000 m autorisé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 48. Course par carte bancaire de plus de 10 km.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Course par carte bancaire de plus de 10 km.
- Observé : carte exclue.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 49. Chauffeur pas encore arrivé.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Chauffeur pas encore arrivé.
- Observé : accepted exclu.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 50. Chauffeur arrivé.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Chauffeur arrivé.
- Observé : arrived autorisé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 51. Client refusant le paiement préalable.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Client refusant le paiement préalable.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 52. Course déjà démarrée.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Course déjà démarrée.
- Observé : in_progress exclu.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 53. Impayé à destination après absence de paiement préalable.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Impayé à destination après absence de paiement préalable.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 54. Tentative d’utilisation frauduleuse du nouveau motif via une requête directe.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Tentative d’utilisation frauduleuse du nouveau motif via une requête directe.
- Observé : motif faux refusé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 55. Commission potentielle de 4,99 €.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Commission potentielle de 4,99 €.
- Observé : 499 centimes exclus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 56. Commission potentielle de 5 €.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Commission potentielle de 5 €.
- Observé : 500 centimes admis.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 57. Commission potentielle supérieure à 5 €.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Commission potentielle supérieure à 5 €.
- Observé : ≥500 admis.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 58. Annulation client avant arrivée.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation client avant arrivée.
- Observé : avant arrivée exclu.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 59. Annulation client après arrivée.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Annulation client après arrivée.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 60. Annulation effectuée par le chauffeur.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation effectuée par le chauffeur.
- Observé : chauffeur exclu du suivi commissions.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 61. Chauffeur ayant seulement une course.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Chauffeur ayant seulement une course.
- Observé : aucun minimum100 courses dans ce suivi.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 62. Cumul de 49,99 €.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Cumul de 49,99 €.
- Observé : 4999 centimes sans avertissement.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 63. Cumul de 50 €.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Cumul de 50 €.
- Observé : 5000 centimes avertissement.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 64. Dépassement du premier seuil en une seule annulation.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Dépassement du premier seuil en une seule annulation.
- Observé : 5499 premier franchissement.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 65. Envoi unique de l’avertissement.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Envoi unique de l’avertissement.
- Observé : un événement avertissement.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 66. Cumul de 49,99 € supplémentaires après avertissement.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Cumul de 49,99 € supplémentaires après avertissement.
- Observé : 4999 post-avertissement sans transmission.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 67. Cumul de 50 € supplémentaires après avertissement.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Cumul de 50 € supplémentaires après avertissement.
- Observé : 5000 post-avertissement transmission.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 68. Transmission unique du dossier administrateur.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Transmission unique du dossier administrateur.
- Observé : date de transmission inchangée en reprise.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 69. Absence de suspension automatique.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Absence de suspension automatique.
- Observé : is_approved/is_online préservés.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 70. Tentative de double comptabilisation.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Tentative de double comptabilisation.
- Observé : cumul inchangé sur reprise.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 71. Commission déjà partiellement perçue lors de l’annulation.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Commission déjà partiellement perçue lors de l’annulation.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 72. Trois annulations admissibles dans une journée.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Trois annulations admissibles dans une journée.
- Observé : trois jours événements sans surveillance.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 73. Quatre annulations admissibles dans une journée.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Quatre annulations admissibles dans une journée.
- Observé : quatre événements journée surveillance.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 74. Annulation effectuée par le chauffeur.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation effectuée par le chauffeur.
- Observé : chauffeur compte espèces.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 75. Annulation effectuée par le client.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation effectuée par le client.
- Observé : client compte espèces.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 76. Annulation avant arrivée.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation avant arrivée.
- Observé : avant arrivée exclu.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 77. Annulation d’une course par carte bancaire.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Annulation d’une course par carte bancaire.
- Observé : carte exclue.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 78. Chauffeur ayant 99 courses au total.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Chauffeur ayant 99 courses au total.
- Observé : 99 total ne suffit pas.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 79. Chauffeur ayant 100 courses au total.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Chauffeur ayant 100 courses au total.
- Observé : 100 total12 % avertit.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 80. Chauffeur ayant 100 courses mixtes carte et espèces.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Chauffeur ayant 100 courses mixtes carte et espèces.
- Observé : 100 mixtes et6/50=12 % avertit.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 81. Taux inférieur à 10 %.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Taux inférieur à 10 %.
- Observé : 9 % non.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 82. Taux exactement égal à 10 %.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Taux exactement égal à 10 %.
- Observé : 10 % non.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 83. Taux strictement supérieur à 10 %.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Taux strictement supérieur à 10 %.
- Observé : 11 % oui.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 84. Cumul sur plusieurs mois.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Cumul sur plusieurs mois.
- Observé : 30/300=10 % non.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 85. Absence de réinitialisation mensuelle.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Absence de réinitialisation mensuelle.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 86. Diminution du taux après de nouvelles courses terminées.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Diminution du taux après de nouvelles courses terminées.
- Observé : 11/120 sous10 % non.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 87. Absence de division par zéro.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Absence de division par zéro.
- Observé : zéro dénominateur pas avertissement.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 88. Absence de notifications répétitives.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Absence de notifications répétitives.
- Observé : un événement cash-warning.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 89. Exclusion des courses de test.
- **Statut : Réussi — unitaire.**
- Méthode/données : Vitest cancellation-rules.test.ts, données artificielles.
- Attendu : Exclusion des courses de test.
- Observé : is_test exclu.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 90. Changement de journée dans le fuseau Europe/Paris.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Changement de journée dans le fuseau Europe/Paris.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 91. Affichage d’un dossier de surveillance.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Affichage d’un dossier de surveillance.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 92. Affichage d’un dossier nécessitant une décision.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Affichage d’un dossier nécessitant une décision.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 93. Accès refusé à un utilisateur non administrateur.
- **Statut : Partiellement vérifié.**
- Méthode/données : Navigateur sans session, SQL non-admin, lectures Cloud.
- Attendu : Accès refusé à un utilisateur non administrateur.
- Observé : /login ; RPC décision refusée ; deuxième compte connecté non testé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 94. Classement sans suite.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Classement sans suite.
- Observé : dismissed journalisé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 95. Suspension temporaire.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Suspension temporaire.
- Observé : désactivation chauffeur temporaire.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 96. Suspension définitive.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Suspension définitive.
- Observé : statut permanent journalisé.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 97. Réactivation.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Réactivation.
- Observé : réactivation hors ligne.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 98. Journalisation des décisions.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Journalisation des décisions.
- Observé : identité admin/date/motif conservés.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 99. Conservation des revenus légitimement acquis.
- **Statut : Réussi — SQL isolé.**
- Méthode/données : Transactions réellement exécutées puis annulées.
- Attendu : Conservation des revenus légitimement acquis.
- Observé : solde inchangé après décisions.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 100. Compatibilité avec les courses enchaînées.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Compatibilité avec les courses enchaînées.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 101. Actualisation du temps d’attente toutes les 45 secondes.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Actualisation du temps d’attente toutes les 45 secondes.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 102. Compatibilité avec les priorités de dispatch.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Compatibilité avec les priorités de dispatch.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 103. Compatibilité avec les notifications push.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Compatibilité avec les notifications push.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 104. Compatibilité avec les Live Activities.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Compatibilité avec les Live Activities.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 105. Absence de surveillance GPS après annulation.
- **Statut : Partiellement vérifié / non testé de bout en bout.**
- Méthode/données : Lecture des branchements ou test apparenté uniquement.
- Attendu : Absence de surveillance GPS après annulation.
- Observé : Pas de résultat complet revendiqué ; limites ci-dessus.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

### 106. Vérification de l’absence de régression sur les fonctionnalités existantes.
- **Statut : Partiellement vérifié.**
- Méthode/données : Suite complète exécutée.
- Attendu : Vérification de l’absence de régression sur les fonctionnalités existantes.
- Observé : 779 réussis,8 échecs préexistants,18 ignorés.
- Fichiers : cancellation-rules/cancellation.server, migrations0031–0039 et interfaces correspondantes.
- Anomalies/corrections : voir limites ; aucun test physique implicite.

## Textes exacts des notifications

### Anomalie de déplacement détectée
Une anomalie a été détectée dans votre déplacement. Votre passager peut désormais annuler sa réservation sans frais.

### Vous pouvez annuler sans frais
Une anomalie a été détectée dans le déplacement de votre chauffeur. Vous pouvez désormais annuler votre réservation sans frais. Nous vous présentons nos excuses pour ce désagrément.

### Votre compensation StrasDrive
À titre exceptionnel, nous vous offrons 10 % de réduction sur votre prochain trajet en guise de compensation. Cette réduction est cumulable avec vos autres réductions. Nous vous présentons nos excuses pour ce désagrément.

### Avertissement — Activité suspecte
Nous avons constaté un nombre important d’annulations associées à votre compte. Ces annulations soulèvent des soupçons concernant la réalisation de courses en dehors de la plateforme StrasDrive. Votre activité fait désormais l’objet d’une surveillance renforcée. Si cette situation se reproduit, votre compte pourra faire l’objet d’une suspension définitive après examen par notre équipe.

### Taux d’annulation anormal
Nous avons constaté un taux inhabituellement élevé d’annulations de courses en espèces après votre arrivée au point de prise en charge. Votre activité fait désormais l’objet d’une surveillance renforcée. En cas de persistance de cette situation, votre compte pourra faire l’objet d’un examen par notre équipe.

## Commit
Ce rapport fait partie du commit final de cette implémentation ; consulter l’historique du projet. Non publié.
