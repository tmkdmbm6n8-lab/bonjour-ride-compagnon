# Optimisation hybride StrasDrive

Branche `feat/hybrid-native-optimization` issue de `main` au commit `516e159545245603c21f7ce2bd77c85f8a809d5a`. Le précédent projet Compose reste sur sa branche. L’index du même commit a été repris dans [l’inventaire source](docs/hybrid-source-inventory.md) avec 47 fichiers de routes d’interface, 11 routes HTTP déclarées, 139 composants et hooks, 135 fichiers de domaine ou d’intégration, 124 chemins API détectés et 125 fichiers Vitest. L’index est un relevé de fichiers et de chemins, pas une preuve de parité.

## Audit de référence

| Fonctionnalité | Implémentation de référence et dépendances | Coût et risque à traiter |
|---|---|---|
| Accueil, connexion, inscription, compte, profils, assistance et administration | React et TanStack Start, Supabase et passerelle Lovable, `src/routes` et `archive-auth.jsx` | Le serveur produit les routes et exécute les actions. Un bundle statique local ne remplace pas ces contrats. Conserver fournisseurs d’identité, redirections et autorisations. |
| Démarrage et mode hors connexion | Conteneur Capacitor sur `https://strasdrive.fr`, écran local de repli, service worker VitePWA, restauration de session, vignette iOS native | Distinguer récupération du document, hydratation et premier écran. La coque et les caches de ressources publiques sont réutilisables. Vérifier la connexion initiale et le retour réseau. |
| Cartographie et navigation | MapLibre GL JS, OpenFreeMap/OpenStreetMap, style `public/map-dark.json`. Leaflet subsiste dans le dépôt. Trafic Google Routes et secours autorisés côté serveur. | Polyline, repères HTML, attribution, gestuelle et couches React doivent conserver les mêmes résultats. Le prototype MapLibre Android précédent a compilé, sans établir la parité tactile ou iOS. |
| Position et approche | `useDriverState` gère les positions envoyées. Le tableau chauffeur et l’accueil chauffeur demandent aussi des positions de rendu. Capacitor Geolocation est déclaré, avec intégration Swift existante. | Supprimer les acquisitions de rendu redondantes sur mobile en réutilisant le vrai fix. Garder les seuils GPS, le rythme d’envoi, la précision et la reprise du suivi. |
| Offres, dispatch, course normale, courses enchaînées et Destination | Interfaces React, socket et sondage, fonctions serveur et règles SQL. Les signaux APNs et FCM sont générés côté serveur. | Des optimisations de rendu et de géolocalisation doivent préserver l’ETA, la promotion, le PIN, la chronologie de dispatch et les délais de notification. |
| Notifications, sons et liens | Plugin Capacitor Push Notifications, APNs et FCM, canaux Android, `native-push.js`, package `capacitor-live-activity` | Vérifier les inscriptions concurrentes, la rotation des jetons, la déconnexion et le comportement en arrière-plan avec des projets de test isolés. |
| Dynamic Island, flèche dorée et fermeture | SwiftUI, ActivityKit, SceneDelegate et composants existants, mécanismes push-to-start et jetons d’update | Intégration déjà native. Tester les transitions système et les fermetures tardives sur iPhone compatible. |
| Réservations, historique, annulations, compensations, gains, portefeuille et impayés | React, réponses de `handleVtc` et fonctions serveur existantes, Supabase RLS | Adapter les chemins clients sans recalcul local et sans modifier les mutations, les transitions ou les garde-fous. |
| Paiement carte, 3D Secure, Connect et virements | Stripe JS, Embedded Checkout, SetupIntent, empreintes et capture, jobs et idempotence serveur | PaymentSheet requiert un contrat compatible avec PaymentIntent ou SetupIntent. Conserver l’autorité du serveur et les portes d’activation. Les essais demandent Stripe sandbox. |
| Messagerie, vocaux, images, position et signalements | Composants React, navigateur, bucket privé, écritures CAS et rétention serveur | Mesurer l’encodage et la mémoire avant changement. Préserver le stockage privé et les limites, notamment les métadonnées et les archives de signalement. |
| Véhicules, documents, Waybill, services chauffeur, Gold, favoris, QR et roue | React, fichiers privés, restrictions serveur, QR et luminosité natifs existants sur Android, StoreKit disponible selon la configuration iOS | Maintenir l’accès aux documents, les flags, les états d’éligibilité et les versions d’activation. |
| Sécurité, session et prévention de fraude | Supabase, stockage local web, protections serveur, plugins de signaux Java et Swift, Keystore/Keychain dans le projet React Native archivé | La migration de stockage doit garder la restauration hors ligne et la révocation. App Attest, Play Integrity et Device Recall demandent une configuration propriétaire et une vérification serveur. |

Le [rapport du travail n°6](docs/lovable/chained-rides-integration-report.md) reste la référence historique. Les contrôles à refaire concernent l’affichage en course active, la position/ETA, la reprise après interruption, les notifications Android/iOS et la promotion visible. La validation SQL historique, les tests de concurrence, les règles tarifaires et le statut désactivé sont conservés dans le rapport d’origine.

## Référence et mesures

Les fichiers de journal d’exécution sont conservés dans le dossier `strasdrive-hybrid-evidence` du workspace. Les contrôles unitaires utilisés pour estimer les traitements évités sont des simulations. Les mesures de terrain demandent un téléphone connecté à une préproduction, une trace de référence et le même scénario après installation.

### Changements implémentés

- Android recharge le plugin Capacitor Geolocation déjà déclaré dans le verrou. La commande Capacitor a régénéré les chemins Gradle locaux. L’implémentation est celle du plugin Kotlin officiel. iOS garde son plugin Swift existant. L’action explicite « ma position » utilise le pont natif lorsqu’il est disponible, conserve les mêmes options et retombe sur l’API du navigateur pour les versions qui n’exposent pas le plugin. Un refus natif conserve le même flux d’erreur. Le code Android de service Google non récupérable laisse fonctionner l’acquisition WebView.
- Le cockpit mobile partage la position réelle du contrôleur chauffeur pour la carte et la navigation. La précision et l’horodatage restent disponibles pour le rendu. Le corps envoyé au serveur conserve les mêmes champs, le même intervalle de 3,5 s et le même heartbeat. La disponibilité, la sortie du mode destination et les actions sensibles gardent leurs propres contrôles. Les navigateurs gardent leurs acquisitions existantes.
- La carte conserve MapLibre GL JS, le fournisseur, le style, les calques et les éléments React. Les copies identiques ne réécrivent plus la source GeoJSON. Une nouvelle géométrie et un rechargement du style redessinent toujours le trajet. Le nettoyage annule le redimensionnement déjà programmé et évite de garder deux instances pour la même clé.
- Les permissions push sont contrôlées avant d’installer les écouteurs classiques. Les quatre abonnements sont retirés par leur propre poignée au départ et leurs callbacks périmés sont ignorés. Les canaux, payloads, actions, sons, priorités et règles d’affectation du backend restent les mêmes. Les flux ActivityKit existants gardent leurs jetons et leurs mécanismes de fermeture.
- Le splash Swift garde le fond, l’animation et le délai maximal. Le rappel natif est annulé lorsque l’écran est prêt ou que sa scène est déconnectée. Les vérifications ne maintiennent plus le contrôleur en mémoire après la fermeture.
- La messagerie garde les prévisualisations en mémoire et évite le cache HTTP des médias signés. La déconnexion annule les téléchargements et leurs délais de reprise, libère les URL de blobs et écarte les notifications locales en attente de ces téléchargements. La logique serveur de rétention et l’enregistrement restent inchangés.
- Le générateur du service worker choisit le répertoire réellement utilisé par le client Vite. Les règles du cache de pages, les documents serveur TanStack Start et les fichiers de secours Capacitor restent en place.

### Scénarios de validation restants

- Sur une préproduction, vérifier sur Android et iOS les autorisations de localisation, le mode approximatif, le positionnement de départ, la stabilité de l’ETA, l’écran verrouillé et le retour de Waze. Comparer les envois GPS et les transitions du travail n°6 sur deux comptes fictifs.
- Pour toute future carte MapLibre Native, comparer la parité des marqueurs, de l’attribution et des interactions avec les fenêtres React sur les deux plateformes. La compilation du prototype Android du précédent chantier ne valide pas ces scénarios.
- Tester les notifications physiques avec un Firebase/APNs isolé et les procédures du travail n°6. Inclure premier plan, arrière-plan, arrêt, refus puis autorisation, rotation, déconnexion et latence. Sur iPhone compatible, revoir ouverture et expiration ActivityKit ainsi que les transitions de la flèche dorée.
- Stripe natif, stockage de session Keychain/Keystore dans Capacitor et attestations ne font pas partie des composants livrés. Les contrats et configurations du tableau d’audit restent à traiter. Les mesures de batterie, CPU, mémoire, FPS et démarrage de l’application complète nécessitent des sessions comparables sur des appareils physiques. Aucun gain chiffré sur ces métriques à ce stade.
- Aucun service supplémentaire payant n’a été ajouté. Le build ne publie ni application ni modification de données. Le compte Stripe Connect et les signatures de distribution restent soumis aux autorisations existantes.

## Compiler et revenir à la référence

Utiliser Node 24, le verrou Bun, le SDK 36 et un JDK 21. Android conserve `fr.strasdrive.app`, iOS `fr.strasdrive.ios` et l’extension `fr.strasdrive.ios.StrasDriveLiveActivity`.

```bash
bun install --frozen-lockfile
npm run test
npm run check:pricing
npm run build
npx cap sync android
cd android
./gradlew :app:assembleDebug :app:testDebugUnitTest :app:assembleDebugAndroidTest :app:bundleRelease
```

Sous macOS, synchroniser iOS avec les dépendances verrouillées puis ouvrir `ios/App/App.xcodeproj` dans Xcode, sélectionner le schéma App et compiler avec l’équipe et les profils existants. La validation TestFlight doit être effectuée sur iPhone et toute distribution demande l’autorisation du propriétaire.

Pour revenir à la référence sur une branche de travail, utiliser `git revert` sur les commits de changement listés ci-dessous, régénérer les packages mobiles depuis le verrou et reconstruire. Le SHA de référence permet aussi de vérifier les résultats dans un worktree indépendant. Le retour sur une version distribuée doit passer par les mécanismes de versionnement des stores et un nouveau déploiement autorisé.

## Résultats vérifiés et artefacts

Journaux dans `/workspace/strasdrive-hybrid-evidence`. Les tests web utilisent les dépendances Bun verrouillées. Les constructions web ont des paramètres Supabase fictifs. L’AVD AOSP 24 était isolé par des règles de sortie IPv4 et IPv6 avant le démarrage de l’application et l’instrumentation. Aucune livraison APNs ou FCM, action de paiement ou modification de compte serveur n’a été exécutée.

| Contrôle | Résultat et journal |
|---|---|
| Vitest avant changement | 825 tests réussis, 24 ignorés, 0 échec. `web-before.log`. |
| Vitest après changement | 835 tests réussis, 24 ignorés, 0 échec. 859 tests au total. `web-delivery.log`. |
| Contrôle tarifaire | 5 contrôles réussis, `pricing.log`. |
| Comparaison cartographique simulée | 200 retours d’un trajet identique de 300 points. 200 appels à `setData` avant, 0 après la création de la source. Une géométrie modifiée redessine le trajet. `map-source-before-after.log`. |
| Construction web | Build client, SSR et Nitro réussi. Avant correction, 0 ressource précachée dans le dossier servi. Après correction, 171 références statiques vérifiées. `web-build-delivery.log`, `pwa-assets.log`. |
| Android Gradle | `assembleDebug`, `testDebugUnitTest`, `assembleDebugAndroidTest` et `bundleRelease` réussis. `gradle-final.log`. |
| APK Android | `android/app/build/outputs/apk/debug/app-debug.apk`. `aapt` confirme `fr.strasdrive.app`, minSdk 24, targetSdk 36. |
| AAB Android | `android/app/build/outputs/bundle/release/app-release.aab`. Artefact release non signé, signature de distribution inchangée. |
| Émulateur | Deux tests instrumentés réussis. L’un contrôle l’identifiant, l’autre charge la classe Kotlin et vérifie l’enregistrement Capacitor. `emulator-instrumentation.log`. |
| Démarrage hors ligne sur émulateur | Premier lancement au-delà du délai ADB. Le second a ouvert l’activité et la page locale de secours. `emulator-startup-retry.log`, `android-offline-screen.png`. La mesure ADB de 7 287 ms concerne le rendu de l’activité sur cet émulateur logiciel, avant la page de secours. Elle ne sert pas de mesure comparative du premier écran métier. |
| iOS et terrain | Xcode et le SDK Apple sont absents du Cloud Linux. Compilation iOS, TestFlight, appareil physique, signaux GPS réels et livraison push restent à vérifier. |

## Historique et fichiers

- `a5345d7` reprend l’inventaire et l’audit initial.
- `173e795` porte la géolocalisation d’interface, la réduction des traitements de carte, le splash iOS et les écouteurs push.
- `ae925e3` corrige la sortie statique du service worker et ajoute le contrôle Android.
- `90d6641` annule les lectures privées en attente et libère les médias de la session.
- `6945284` préserve la localisation sur Android sans services Google utilisables.

Fichiers créés et modifiés depuis la référence.

- `HYBRID_NATIVE_OPTIMIZATION.md`
- `android/.gitignore`
- `android/app/capacitor.build.gradle`
- `android/app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java`
- `android/capacitor.settings.gradle`
- `docs/hybrid-source-inventory.md`
- `ios/App/App/SceneDelegate.swift`
- `src/components/driver/DriverHome.jsx`
- `src/components/maps/MapView.jsx`
- `src/hooks/useDriverState.js`
- `src/hooks/useGeolocation.js`
- `src/lib/archive-auth.jsx`
- `src/lib/chat-media-cache.js`
- `src/lib/map-route.js`
- `src/lib/native-push.js`
- `src/lib/pickup-location.ts`
- `src/routes/_authenticated.dashboard.jsx`
- `src/routes/_authenticated.driver.dashboard.jsx`
- `src/test/chat-media-cache-lifecycle.test.ts`
- `src/test/map-route.test.ts`
- `src/test/pickup-location.test.ts`
- `src/test/push-permission-retry.test.ts`
- `src/test/use-geolocation-lifecycle.test.tsx`
- `vite.config.ts`
