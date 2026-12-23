# StrasDrive — import fidèle de l’archive

## Migration complète Mapbox — 12 décembre 2026
- [x] Inspecter le ZIP de feat/mapbox-web et relever les anomalies ; aucun fichier natif importé.
- [x] Enregistrer le nouveau choix : remplacer Google par Mapbox pour affichage, adresses et itinéraires ; préserver les formules tarifaires, commissions, paiements et dispatch.
- [x] Vérifier les scopes officiels demandés par l’utilisateur : aucun scope secret fonctionnel nécessaire pour Directions/Geocoding ; styles:read et fonts:read pour la carte vectorielle, aucun accès administratif ajouté.
- [x] Vérifier le jeton déjà dans .env sans afficher sa valeur : public (pk.), utilisable uniquement pour la carte selon les instructions du connecteur.
- [ ] Connecter Mapbox avec les credentials serveur nécessaires — connexion refusée ; Google reste lié pour ne pas casser le service actuel. Le guide Lovable exige sk. côté serveur, alors que les APIs Directions/Geocoding Mapbox ne demandent aucun scope secret dédié : ne pas attribuer une permission administrative inutile pour obtenir ce format.
- [ ] Remplacer les appels Google et le fond de carte, corriger marqueurs/cadrage et attributions, adapter les mentions juridiques.
- [ ] Synchroniser dépendances Bun/npm et retirer seulement les anciennes bibliothèques inutilisées.
- [ ] Exécuter tous les tests, la compilation et les vérifications visuelles ; documenter les limites et toute incidence du nouveau fournisseur sur les distances/durées des estimations.
- [ ] Déconnecter Google lors de la bascule validée ; ne pas publier ni modifier les fichiers natifs.

## Stripe Connect — 10 décembre 2026
- [x] Intégrer les versements bancaires instantanés avec autorisation réelle désactivée, distincts des transferts Connect.
- [x] Conserver les frais validés séparés des frais Stripe constatés ; ne jamais facturer un frais estimé comme réel.
- [x] Appliquer le choix confirmé : frais Stripe justifiés + 0,50 € de service, provision régularisée sans dépasser le total autorisé ; cinq scénarios SQL isolés réussis.
- [x] Ajouter les statuts bancaires, journal durable, rapprochement automatique et gestion des contestations sans débit automatique.
- [x] Vérifier création Connect de test, signatures/rejeu du webhook, accès administrateur temporaire, tests et tarifs ; rapport dans docs/lovable/stripe-connect-integration-results.md.
- [ ] Activer en réel et vérifier la chaîne bancaire non vide — bloqué par le questionnaire Stripe, l’inscription réglementaire d’un chauffeur de test et l’autorisation de mouvement d’argent.
- [ ] Activer la tâche horaire et les nouveaux événements réels — préparation terminée mais publication non autorisée ; tâche suspendue, webhook test configuré.

## Annulations, dédommagements et suspicion de fraude — 9 décembre 2026
- [x] Intégrer le seuil de détour validé : écart supérieur à 500 m maintenu pendant trois minutes ; exclusions GPS testées unitairement.
- [x] Lire le cahier des charges intégral et identifier les règles et fonctions financières existantes sans modifier les données réelles.
- [x] Ajouter les règles serveur d’annulation, d’approche et d’attente, désactivées ; 72 tests unitaires conservés.
- [x] Ajouter les opérations financières atomiques et leur réconciliation, désactivées ; capture/libération/remboursement Stripe sandbox exécutés.
- [ ] Finaliser la libération des compensations lors d’un checkout abandonné et valider leur cumul — raccordement et décision métier en attente, non activé.
- [x] Ajouter les deux dispositifs antifraude et la page admin ; seuils et décisions SQL isolés vérifiés, aucun compte réel restreint.
- [ ] Compléter la pagination des preuves admin et le raccordement de purge des historiques additionnels — non finalisés, dispositifs désactivés.
- [x] Adapter les écrans, notifications préparées, recalcul ETA à la lecture et documents juridiques en projet.
- [x] Rapporter les 106 scénarios avec leurs limites ; suite finale 779 réussis / 8 échecs préexistants / 18 ignorés, compilation OK.
- [ ] Vérifier le parcours complet sur comptes passager/chauffeur et appareils réels, webhooks et notifications — non exécuté, aucune validation à 100 %.
- [ ] Obtenir la validation des seuils d’écart non définis, des points juridiques et l’autorisation d’activation financière — en attente de l’utilisateur.

## Préparation iPhone — 6 décembre 2026
- [x] Ajouter les descriptions françaises pour le microphone, l’appareil photo et la photothèque.
- [x] Aligner les identifiants iOS sur fr.strasdrive.ios (application et extension, Debug/Release) ; 12 tests réussis et fichiers plist valides. Le contrôle de tarification conserve son échec préexistant sur vtc-routing.js, non modifié.
- [ ] Compiler et vérifier les autorisations et notifications sur iPhone — nécessite Xcode et un appareil réel ; aucune publication sans accord.

## Espèces — 29 novembre 2026
- [x] Supprimer le plafond par course et le réglage admin ; autoriser la course de dépassement, bloquer à partir de 20 € de dette et rétablir sous 20 € (44 tests réussis, règlement Cloud vérifié sans transaction réelle).
- [ ] Vérifier cette règle sur un parcours connecté réel — aucun accès administrateur/chauffeur autorisé disponible ; aucune course ni transaction financière créée.

# Application native React Native
- [x] Ajouter et tester les points de connexion/renouvellement publics sans ouvrir les accès métier (connexion réelle, renouvellement et relecture du compte validés).
- [x] Ajouter la passerelle HTTP authentifiée qui réutilise les contrôles métier existants.
- [x] Brancher le transport React Native sur cette passerelle sans embarquer de secret.
- [x] Vérifier les accès, les erreurs et le contrat réseau par des tests automatisés et une vraie session temporaire.
- [ ] Valider la connexion et une lecture de compte depuis un iPhone et un Android réels après publication.

## Corrections demandées le 24 novembre
- [x] Valider la protection des paiements sans modifier les tarifs (5 contrôles réussis).
- [x] Corriger les résultats d’adresse vides et le contrôle des QR expirés.
- [x] Restaurer Découvrir et sortir du chargement en cas d’échec Gold.
- [x] Corriger les erreurs de vérification existantes (96 tests réussis, build OK).
- [ ] Vérifier le parcours sur un compte chauffeur réel — la session temporaire fournie ne permet pas de charger les pages connectées ; aucun compte chauffeur autorisé disponible.

- [x] Importer le code source sans secrets ni fichiers générés ; conserver une copie originale non exécutée.
- [x] Restaurer les écrans et les styles d’origine dans l’aperçu Lovable.
- [x] Traduire les textes en français et afficher les euros, sans conversion des montants.
- [x] Vérifier les pages publiques sur ordinateur et téléphone ; tests de navigation et euros réussis.
- [ ] Vérifier les parcours connectés client, chauffeur et administration — aucun compte confirmé disponible.
- [ ] Finaliser et vérifier les adaptations de courses, permissions, portefeuille et suivi en direct — migration fonctionnelle non terminée.
- [ ] Importer les données et comptes existants — exports absents.
- [ ] Vérifier Stripe et stockage existants — accès sécurisés nécessaires.

# Conformité légale France
- [x] Rémunération chauffeurs ARPE (9 € net/course, 30 € net/h approche comprise, 1 €/km) garantie par les prix passagers, vérifiée en fin de course.
- [x] RGPD : case d'acceptation à l'inscription, export des données, demande de suppression, effacement automatique selon les durées annoncées.
- [x] Mentions légales, CGU et politique de confidentialité alignées sur le fonctionnement réel.
- [ ] Coordonnées réelles de la société (raison sociale, SIREN, TVA, adresse, directeur de publication, n° de centrale de réservation, médiateur) — en attente de l'utilisateur.
- [ ] Indicateurs annuels d'activité et de revenus des chauffeurs à publier (art. L7342-9 Code du travail) — à confirmer avec l'utilisateur.

# Attribution des courses
- [x] Niveau prioritaire par chauffeur, choisi par l'admin.
- [x] Envoi : prioritaires tous ensemble → le plus proche seul quelques secondes → tous ensemble, le premier qui accepte.
- [x] Notification du chauffeur prioritaire : distance jusqu'au client et mention « très rentable / rentable / non rentable », il choisit d'y aller ou non.

# Logo
- [x] Remplacer le logo « K » par un logo « SD » dans le même style (carré noir arrondi, point doré).

# Confort mobile (demande du 14/11)
- [x] Messages du chat plus visibles
- [x] Saisie du code PIN visible au-dessus du clavier
- [x] GPS lancé automatiquement à l'acceptation et à la prise en charge
- [x] Carte : déplacement/zoom uniquement à deux doigts (Voyager et Conduire)
- [x] Client : voir les chauffeurs proches et zoom automatique dessus après l'adresse
- [x] Suggestions d'adresse en temps réel sous le champ
- [x] Son de notification (distinct par type)

# Itinéraire en temps réel (demande du 14/11)
- [x] Itinéraire calculé par Google Routes avec trafic en temps réel (OSRM en secours)
- [x] Temps de trajet et heure d’arrivée affichés sur la course (client, chauffeur, offre)
- [x] Plus de ligne droite muette : « durée estimée » affichée, aucun tracé

## Alerte de message bien visible
- [x] Grande alerte « Nouveau message » en haut de l'écran + bouton Discussion mis en évidence (passager et chauffeur)

## Virements chauffeurs hebdomadaires
- [x] Gains chauffeurs conservés sur la plateforme, virement automatique chaque semaine dimanche→lundi minuit (heure de Paris)
- [x] Retrait anticipé avant la date : 0,50 € de frais
- [x] Course en espèces : la commission (5 %) que le chauffeur doit est récupérée automatiquement sur sa prochaine course payée par carte/portefeuille
- [ ] Virement réel vers la banque des chauffeurs — en attente de la connexion d'un compte Stripe (clé secrète)

# Notifications push Android (demande du 16/11)
- [x] Notification push d’offre de course quand l’app Android est en arrière-plan (bannière visible, son)
- [ ] Nouvel APK avec les notifications — en attente du fichier google-services.json de Firebase
- [ ] App iPhone (IPA) — reportée à la demande de l'utilisateur

# Dynamic Island iOS — vraies offres (27 novembre)
- [x] Corriger la fermeture native des activités démarrées par Apple et la remontée du jeton sans écran web ; 31 tests réussis (acceptation/refus, jeton tardif, secours classique). Compilation Swift et validation réelle iPhone restent à faire sur le Mac.
- [x] Aligner le pont Capacitor et le format Apple sur `capacitor-live-activity` / `GenericAttributes`.
- [x] Enregistrer les jetons de démarrage et de fermeture pour Tata (`world.poker74@gmail.com`) et le bon appareil, avec déconnexion et changement de compte.
- [x] Fermer la bulle au refus, à l’acceptation par un chauffeur et à l’expiration sans ouverture de l’app.
- [x] Autoriser les vraies offres et éviter deux alertes sur un même appareil, sans supprimer le secours classique.
- [x] Corriger la remontée du jeton de fermeture et fermer les activités périmées au retour dans l’app (code et tests).
- [x] Vérifier les tests et documenter séparément la synchronisation Xcode et la publication.
- [x] Adapter le widget réellement installé affichant « Course » — fichier Swift reçu ; remplacement préparé avec le même nom, gain et compte à rebours.
- [ ] Validation sur iPhone depuis l’écran d’accueil après publication autorisée et synchronisation Xcode — test utilisateur requis.

# Vocaux façon Snapchat (17/11)
- [x] Bouton micro à droite, bulle qui suit le doigt, glisser à gauche = corbeille
- [x] Lecture : bouton play rouge, onde, vitesse 1x/1,5x/2x, durée

# Page course chauffeur (17/11)
- [x] Contenu centré, rien ne déborde à droite
- [x] Textes des onglets du bas visibles sans défiler

# Chauffeur favori et clients privés (19/11)
- [x] Chauffeur favori en tête du comparateur avec son temps d’arrivée et son prix ; choix explicite → proposé à lui seul 30 s, sinon dispatch normal (favori inclus)
- [x] Annulation identique aux clients ordinaires
- [x] Onglet passager « Favori » (fiche, retrait avec confirmation, message Inbox au chauffeur)
- [x] Bouton « Mettre ce chauffeur en favori » en fin de course, avec confirmation de remplacement
- [x] Page chauffeur « Clients privés » : QR code renouvelé toutes les 5 min + liste des clients
- [x] Scan du QR avant inscription (invitation gardée 24 h), paiement carte qui garde le choix du favori
- [x] Politique de confidentialité et nettoyage nocturne des invitations
- [ ] Attente d’un favori déjà en course (file d’attente) — non demandé pour l’instant : un favori en course est affiché « En course » et ne peut pas être choisi

## Dispatch simultané — 8 décembre 2026
- [x] Implémenter les fenêtres individuelles, transitions et notifications sans doublons (version active avec relais au mieux effort, sans garantie hors ligne).
- [x] Préparer la protection transactionnelle et vérifier les tests réellement exécutés (134 tests, dont 8 appels SQL réels sans écriture).
- [ ] Activer le déclenchement serveur durable à +3 s — bloqué : rester sur Lovable sans service supplémentaire, choix confirmé ; aucun mécanisme disponible ne garantit cette échéance.
- [x] Fournir le rapport et vérifier la non-régression ; protection tarifaire en échec préexistant sur vtc-routing.js, non modifié.

## Courses enchaînées — 8 décembre 2026
- [x] Sécuriser la réservation anticipée et la promotion atomique sans affaiblir `one_active_driver`.
- [x] Connecter l’éligibilité Google Routes, le dispatch, les annulations et la reprise après interruption.
- [x] Ajouter les écrans chauffeur/passager, les notifications et le réglage admin désactivé par défaut.
- [x] Exécuter les tests ciblés, SQL isolés et la non-régression, puis livrer le rapport du Travail n°6 (94 tests ciblés et 17 contrôles SQL réussis ; huit échecs hors périmètre documentés).
- [ ] Vérifier les notifications et le parcours complet sur appareils réels — validation utilisateur nécessaire après publication ; fonctionnalité désactivée par défaut.

## Test de charge — 15 décembre 2026
- [x] Isoler les 600 comptes test (dispatch séparé, carte simulée, OpenStreetMap), 75 favoris, 20 prioritaires ; parcours complet vérifié avec deux couples client/chauffeur test.
- [ ] Publier pour que l’isolation soit active sur le site et les applis — avant tout test simultané.
- [ ] Effacer les 600 comptes et leurs données (`bun scripts/cleanup-load-test.mjs --confirm`) — attend la demande explicite de l’utilisateur après ses tests.

## Bascule Stripe — 21 décembre 2026
- [x] Ajouter le mode partagé Test / Live, sa confirmation admin et les protections des opérations en cours.
- [x] Remettre le mode réel et fermer les sessions abandonnées confirmées expirées par Stripe sans supprimer les comptes.
- [x] Vérifier 37 tests ciblés et les boutons admin sur une session temporaire ; compilation OK. Contrôle tarifaire en échec préexistant sur la tranche estimates, inchangée par cette demande.

## Vérification téléphone par SMS
- [x] Relier la connexion GatewayAPI existante à StrasDrive.
- [x] Codes temporaires, validation et protection des modifications de numéro.
- [x] Inscription et profil web et écrans natifs iPhone/Android.
- [ ] Compilation et essais sur appareils iPhone/Android — nécessitent les outils Apple et Android.
- [x] 56 tests ciblés, essais SQL annulés, confidentialité et parcours web vérifiés ; examen de sécurité sans défaut critique.
- [x] Une seule demande SMS réelle acceptée par GatewayAPI depuis StrasDrive.
- [ ] Résoudre la non-réception : le prestataire accepte la demande, mais ses consultations solde/statut répondent introuvable via la connexion. Attend la capture du Traffic log demandée à l’utilisateur ; aucun nouvel envoi.
