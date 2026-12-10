# StrasDrive — intégration Connect du 10 décembre 2026

## Résultat et rectification

La confirmation antérieure d’une activation Connect « 100 % opérationnelle » était incorrecte. Une création Express en production a été refusée par Stripe avec le motif « complete your platform profile ». Les indicateurs Payments et transfers ne prouvent pas la possibilité de créer un compte connecté. Aucune création live réussie, aucun versement bancaire réel et aucune activation financière ne sont revendiqués.

## Ajouts dans le projet

- Création Express Accounts V2 avec adresse e-mail lue côté serveur, inscription recipient, clé d’idempotence par chauffeur et sauvegarde protégée contre les changements concurrents. Les comptes existants conservent leur inscription V1 ; le SDK, la version Stripe et la passerelle ne changent pas.
- Deux étapes distinctes : transfert du solde plateforme vers Connect, puis versement standard ou instantané vers la banque. Un transfert ne produit plus à lui seul le statut « Versé ».
- Contrôle d’éligibilité du compte bancaire instantané et des fonds instantanés. Une indisponibilité ne déclenche ni deuxième débit ni remboursement prématuré.
- Journal durable des identifiants bancaires, états, frais constatés et contestations. Rapprochement par lecture des objets Stripe actuels, indépendant de l’ordre des événements ; récupération bornée des références après perte de réponse. Plus de 100 résultats ou une ambiguïté nécessitent un examen humain.
- Échec bancaire : les fonds peuvent encore être dans Connect, donc aucun recrédit du portefeuille. Retour intégral confirmé : recrédit SQL idempotent ; retour partiel : examen humain.
- Contestations : état actuel, montant, motif et échéance des justificatifs visibles dans l’administration, sans prélèvement automatique sur les revenus. La réponse juridique et la soumission de justificatifs restent humaines ; aucun litige réel n’a été ouvert pour ce test.
- Protection d’accès administrateur et protection des appels planifiés. Le nouveau réglage d’autorisation réelle est faux, sans bouton d’activation ajouté.

## Frais choisis par l’utilisateur

Frais Stripe justifiés + **0,50 € de service StrasDrive**, séparés. Une estimation n’est pas facturée comme frais réel. Le montant annoncé à la demande comprend une provision maximale : seul le montant justifié est finalisé, le reste est restitué, sans dépasser le total autorisé. Un coût au-delà de la provision n’est pas prélevé davantage sur le chauffeur. Quand le justificatif n’est pas disponible, les frais restent en provision, non finalisés. Les versements hebdomadaires restent gratuits pour le chauffeur.

Le justificatif automatique exige une écriture Stripe correspondant au versement, en EUR, avec détails des frais Stripe. Les frais de paiement initial, de remboursement et les marges application ne sont pas confondus avec ces coûts. Si Stripe facture un coût ailleurs sans lien exploitable avec le versement, ce coût ne devient pas un frais « réel confirmé » par approximation.

Exemple SQL testé : retrait maximal 10 €, net bancaire 9 €, provision 1 € ; coût Stripe justifié 0,20 € + service 0,50 € = 0,70 € définitifs ; 0,30 € restitués, débit final 9,70 €.

## Vérifications réellement exécutées

- Stripe test : création Express V2 autorisée ; lien d’inscription créé ; lecture compatible avec les versements V1 ; compte de test fermé. Aucun transfert, même de test, n’a été envoyé pendant cette vérification.
- Tests automatisés : parcours en deux étapes, reprise sans deuxième mouvement, références perdues, compte instantané inéligible, manque de fonds instantanés, refus du réel, contrôles de montant/devise/environnement, échecs et retours, contestation sans débit.
- PostgreSQL 17 isolé, socket Unix privé et aucune écoute TCP : cinq scénarios de frais exécutant la fonction de production extraite sans modification de la migration. Coût réel + service, restitution, idempotence, coût inconnu, plafond autorisé et gratuité hebdomadaire vérifiés.
- Navigateur : espace administrateur connecté avec un compte temporaire de test, verrou réel visible, aucune erreur navigateur. La liste réelle était vide : ce n’est pas une recette bancaire avec une vraie demande.
- Webhook local : signature invalide → 400 ; signature test valide → 200 ; répétition → 200 avec une seule ligne de journal. L’événement synthétique n’était relié à aucun portefeuille ; sa ligne de test a été supprimée.
- Rapprochement local : sans autorisation → 401 ; appel autorisé → 200, zéro opération et zéro envoi. Ce résultat ne prouve pas le rapprochement d’un portefeuille réel non vide.
- Protection des tarifs : cinq contrôles réussis, aucune empreinte rafraîchie.
- Suite globale finale : **825 tests réussis, 24 ignorés, aucun échec** (122 fichiers réussis, trois ignorés). Les ignorés restent : 14 scénarios d’annulation en base, deux scénarios Stripe d’annulation et huit scénarios de dispatch en base, soumis à leurs conditions externes. Les cinq scénarios PostgreSQL isolés de frais sont comptés séparément.
- Compilation et contrôle TypeScript : dernier signal de l’aperçu « build OK ». Aucun build manuel ni vérification TypeScript manuelle supplémentaire n’est revendiqué.
- Lint ciblé des fichiers pris en charge : réussi après corrections. La configuration existante n’analyse pas les deux fichiers JSX ; aucune validation lint complète du dépôt n’est revendiquée.

## Planification et blocages

- La tâche horaire de rapprochement est créée mais **suspendue**, confirmation de l’état inactive effectuée. Elle représente 24 appels par jour lorsqu’elle sera activée. Elle ne peut être activée avant que sa nouvelle cible soit publiée avec autorisation.
- Les nouveaux événements ont été ajoutés au webhook **test**, dont la cible dessert l’aperçu. Le webhook réel n’a pas été modifié pour ne pas envoyer d’événements à un ancien traitement publié qui ne les prend pas encore en charge.
- La livraison des événements provenant des comptes connectés doit être validée avec un compte réellement inscrit ; l’ajout d’événements au webhook de plateforme ne constitue pas, seul, cette preuve.
- Le questionnaire Connect réel reste à finaliser côté Stripe ; la cause de la boucle d’interface et sa résolution sur ordinateur ne sont pas prouvées.
- Aucun chauffeur de test n’a terminé l’inscription réglementaire avec une banque instantanée éligible. La chaîne bancaire réelle et les frais réels de production restent à vérifier après autorisation.
- Les 24 tests ignorés ne deviennent pas réussis : ils conservent leurs conditions externes de campagne.
- Rien n’a été publié ; aucune clé privée n’a été ajoutée au code ; aucun montant de course, commission de course, règle antifraude ni interrupteur existant n’a été changé.

Cette livraison est une intégration préparée et vérifiée dans le projet, **pas une activation bancaire réelle**.