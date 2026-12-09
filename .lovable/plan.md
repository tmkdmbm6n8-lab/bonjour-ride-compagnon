# StrasDrive — Annulations, dédommagements et prévention des fraudes

## Objectif et sécurité

Implémenter tout le document transmis, avec les 106 scénarios de vérification. Préserver barèmes, commissions, Gold/clients privés, fenêtres de dispatch et protections des courses enchaînées.

**Les nouvelles opérations financières resteront désactivées pour les courses réelles jusqu’à votre autorisation explicite**, même après les tests. Aucun prélèvement réel, aucune perturbation de course réelle, aucune suppression de données existantes, aucun service tiers payant ajouté.

## Écarts confirmés

Actuellement : frais ordinaires de 3 € après arrivée hors espèces ; absence débitée du solde interne ; seuil fondé sur l’approche chauffeur ; deux détecteurs d’immobilité. Les remplacer sans doublons. Deux circuits carte nécessitent capture partielle ou remboursement selon l’encaissement préalable. Le cache enchaînement de 45 secondes ne remplace pas un recalcul périodique.

## 1. Annulation et approche

- Recherche et réservation enchaînée encore en attente : gratuité conservée.
- Après acceptation effective : gratuit avant 180 secondes, 7,27 € à partir de 180 secondes, sauf anomalie confirmée ou protection explicitement conservée.
- Horodatage serveur d’acceptation ; pour l’enchaînement, départ après promotion en course active. Téléphone, réouverture et actualisation ne réinitialisent rien.
- Retard seul, même de 45 minutes : aucune gratuité si l’approche reste cohérente.
- Détecter immobilisation supérieure à cinq minutes, éloignement, mauvaise direction et écart/détour avec échantillons valides. Exclure pertes GPS, positions périmées et attente après arrivée.
- Persister l’anomalie et la gratuité ; aucune annulation, indemnisation ou suspension automatique.
- Documenter et faire valider les seuils d’écart non définis avant activation. Une simple absence de progrès en embouteillage ne prouve pas une mauvaise direction.

## 2. Notifications et remise de compensation

- Une notification d’anomalie par destinataire, avec les textes exacts fournis ; première notification passager sans annonce de remise.
- Après annulation gratuite confirmée liée à l’anomalie seulement : compensation de 10 % sur le prochain trajet, puis notification distincte « Votre compensation StrasDrive » avec le texte exact demandé.
- Attribution, réservation et consommation atomiques ; aucun doublon ni utilisation simultanée. Un devis ne consomme rien.
- Cumul avec les autres remises ; préserver réservations confirmées et snapshots carte. Séparer prix passager remisé, base de commission et financement plateforme pour ne pas réduire silencieusement le revenu chauffeur.
- Chauffeur responsable exclu uniquement de la course utilisant la compensation : favori, priorité, proches, générale, Fair Share, destination, course parfaite et enchaînement. Contrôle aussi au moment de l’acceptation atomique.
- Aucun blocage permanent ; traitement de plusieurs compensations disponibles à préciser avant activation, sans inventer de plafond.

## 3. Attente, absence et espèces

- Compteur seulement après arrivée GPS valide dans la zone existante : deux minutes gratuites puis cinq payantes. Go 0,72 €/min, Comfort/XL 0,98 €/min, Pet selon gamme.
- Absence : annulation à partir de sept minutes ; trajet client inférieur à 10 km, base existante compatible ; à partir de 10 km, 50 % du prix sans plafond ajouté, soit 20 € sur 40 € et 50 € sur 100 €.
- Répartition selon la commission réellement enregistrée sur la course, Gold compris.
- Autorisation carte : capture du montant dû et libération du reste. Carte déjà encaissée : remboursement de la différence sans deuxième débit. Frais dépassant l’autorisation : complément bancaire autorisé ou échec à réconcilier, jamais capture impossible/dette fictive.
- Espèces : dédommagement admissible financé par StrasDrive et visible dans les revenus ; distinguer commission et coût plateforme, aucun faux encaissement client.
- Motif exact « Le client refuse de payer la course à l’avance. » : seulement espèces, trajet ≥ 10 km, arrivée valide, pas démarré. Contrôle serveur ; aucun nouveau dédommagement pour ce motif.
- Informer les deux parties du paiement préalable et des limites de prise en charge des impayés, sous réserve de validation juridique.

## 4. Deux suivis antifraude indépendants

### Commissions potentielles

- Dès la première course : annulation client après acceptation et arrivée valide, commission potentielle ≥ 5 €. Tests et annulations chauffeur exclus.
- Potentiel et commission réellement reçue séparés.
- Surveillance silencieuse avant 50 € ; avertissement unique au premier franchissement ; dossier après 50 € supplémentaires issus des nouveaux événements post-avertissement.
- Conserver avant/après avertissement, dates et cumul total ; aucune réinitialisation, aucune suspension automatique.

### Annulations espèces

- Annulation après arrivée par client ou chauffeur ; conserver l’événement même si la course repart en recherche.
- Quatre événements dans une journée Europe/Paris : surveillance silencieuse sans restriction.
- Ratio historique : annulations espèces après arrivée / courses espèces avec arrivée valide. Carte exclue du ratio.
- Avertissement unique avec au moins 100 courses au total et ratio strictement > 10 % ; exactement 10 % ne déclenche rien.
- Total proposé : courses distinctes acceptées, actives ou terminées/annulées, hors tests et simples offres. Documenter et dédupliquer les réattributions.
- Aucune réinitialisation mensuelle, aucun seuil de récidive ajouté, aucune suspension automatique.

## 5. Administration et interfaces

- Page **Suspicion de fraude** : deux suivis séparés, identité chauffeur, volumes carte/espèces, annulations avant/après arrivée et par auteur, ratio, journées surveillées, commissions, cumuls, motifs et historique.
- Statuts : surveillance silencieuse, avertissement envoyé, à examiner, en cours d’examen, classé sans suite, suspension temporaire, suspension définitive.
- Notes, classement, suspension et réactivation contrôlés côté serveur. Journal de chaque décision : administrateur, date, motif et action. Revenus acquis préservés ; course active terminable en sécurité.
- Interrupteurs indépendants : finances, anomalies, compensations, chacun des deux suivis. Activation financière protégée côté serveur.
- Passager : frais/gratuité décidés par le serveur, confirmation d’annulation, compensation après confirmation, information paiement préalable.
- Chauffeur : anomalie, attente, motif conditionnel, dédommagements dans les revenus et avertissements exacts.
- Enchaînement : recalcul partagé à intervalle de 45 secondes via les rafraîchissements existants, sans nouveau chauffeur ni prix. Ne pas promettre une échéance garantie toutes les applications fermées avec Lovable seul.

## 6. Confidentialité et validation juridique

- CGU et conditions chauffeur : frais, paiement préalable, indemnisation, impayés et section « Suspension, restriction et fermeture des comptes ».
- Confidentialité : compteurs, examen humain, notifications, droits de réexamen ; seuils internes non publiés.
- Aucun suivi GPS après annulation. Preuves limitées à l’approche active ; agrégats historiques sans conservation illimitée des positions/identités passagers.
- Validation préalable : proportionnalité des frais/dédommagements, paiement préalable, rémunération après remise, suspension/réexamen et conservation. L’implémentation ne vaut pas avis juridique.

## Détails techniques

- Réutiliser `handleVtc`, Stripe et les gardes participants/admin ; modules ciblés de règles pures, coordination financière et statistiques. Aucun service externe ni nouvelle Edge Function.
- Migrations additives Lovable Cloud : paramètres désactivés, événements immuables d’arrivée/annulation, opérations financières, compensations, agrégats, dossiers/décisions et file de reprises. GRANT explicites, RLS, fonctions financières réservées au serveur.
- Verrous et unicité par course/compensation/événement ; horodatages base. Préserver `one_active_driver`, `one_queued_driver` et les gardes d’acceptation.
- Stripe et la base ne sont pas une transaction unique : intention durable, clé Stripe stable, confirmation/réconciliation. Résultat ambigu = traitement en cours, jamais deuxième prélèvement/crédit.
- Webhooks signés, reprises par tâches Lovable authentifiées, programmation réellement vérifiée. Événements de notification uniques ; livraison exactement une fois non garantie par APNs/FCM après réponse réseau ambiguë.
- Index, agrégats incrémentaux et pagination ; aucun balayage historique à chaque position GPS.

## Tests et rapport final

- Rapporter individuellement les **106 scénarios** : méthode, données, attendu, observé, valeurs, fichiers, corrections et statut.
- Tests unitaires des montants/temps/seuils ; SQL réel en transactions annulées ; concurrence et accès avec deux comptes et sans connexion.
- Stripe test uniquement : autorisation, capture partielle, remboursement, libération, échec, webhooks et reprise ambiguë. Environnement indisponible = tests non réalisés, pas validés par simulation.
- Parcours connectés client/chauffeur/admin avec comptes de test et formats mobile/ordinateur. Notifications et permissions iOS/Android réelles : tests physiques séparés.
- Non-régression dispatch, Gold, favoris, enchaînement, revenus, chat et paiements ; protection tarifaire sans rafraîchir les empreintes pour masquer un échec.
- Rapport exhaustif : fichiers créés/modifiés/supprimés, migrations, RLS, textes exacts, tâches, coûts, risques, erreurs existantes/nouvelles, résultats, interrupteurs, limites, compilation/TypeScript/lint et commit. Ne pas annoncer 100 % avec des éléments non livrés/testés.

