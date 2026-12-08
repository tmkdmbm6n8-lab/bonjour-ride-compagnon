# StrasDrive — Dispatch simultané : rapport d’implémentation et de tests

Date : 8 décembre 2026.

## État réel

**Version préparée et testée, mais non activée pour les nouvelles courses.** Le choix « rester sur Lovable, sans service supplémentaire » a été respecté. Aucun service payant ni tâche permanente n’a été ajouté. Aucune publication n’a été effectuée.

Les courses actuelles restent sur le fonctionnement antérieur. Les fenêtres simultanées s’appliquent uniquement aux courses explicitement versionnées avec `dispatch_windows.version = 2`. Le code ne marque pas automatiquement les nouvelles courses ainsi.

L’envoi autonome à +3 secondes, lorsque toutes les applications sont fermées ou en arrière-plan, nécessite un déclencheur différé fiable. Aucun service disponible dans ce projet ne garantit cette échéance. Une tâche à la minute ne répond pas à cette exigence ; un temporisateur dans une application ou un serveur éphémère n’est pas une garantie durable. Le point de rappel serveur est prêt et protégé, mais aucun planificateur ne l’appelle automatiquement.

**Il ne serait donc pas exact de déclarer la modification intégralement active ou les trois anomalies de durée corrigées sur le site en production.** Elles sont traitées dans la version préparée, dont les règles temporelles ont été testées.

## Nouveau schéma préparé

```text
Favori privé / Destination : 45 s inchangées
                 |
Prioritaires : tous ensemble, 45 s
  aucun prioritaire : phase ignorée
  refus de tous : transition immédiate
                 |
T0        Proches : offre de 10 s chacun
T0 + 3 s  Autres éligibles : offre de 10 s chacun
          Proches : encore 7 s, sans renvoi ni remise à zéro
T0 + 10 s Fin des offres proches
T0 + 13 s Fin des offres générales -> no_drivers
```

Si tous les proches refusent avant +3 s, la générale commence au moment du refus du dernier proche ; elle dure 10 s. Si aucun proche n’est éligible, elle démarre directement pour 10 s.

Les destinataires et les dates d’émission/expiration sont enregistrés individuellement. Le changement de phase ne recrée pas leurs offres. Un rappel tardif ne décale pas artificiellement les échéances : la générale conserve sa date cible et sa fin initialement prévues.

## Modifications réalisées

- Nouveau modèle pur `dispatch-windows.js` : destinataires persistés, fenêtres de 10 s, exclusivité de 3 s, chevauchement, refus anticipés, expiration individuelle et fin de recherche.
- `vtc-dispatch.js` : applique ce modèle uniquement aux courses versionnées ; conserve la logique antérieure pour les autres courses ainsi que les priorités privées/Destination et les filtres existants.
- `vtc.server.js` : retourne au chauffeur sa propre échéance et son identifiant d’émission ; permet l’acceptation d’un proche malgré la transition générale ; protège les mises à jour concurrentes par comparaison de l’état ; relance le calcul après un refus versionné.
- SQL : colonne facultative et déclencheur qui vérifie l’offre individuelle au moment de l’attribution. Une offre expirée, refusée, absente ou incomplète est rejetée. Les protections existantes et index d’unicité sont conservés.
- Notifications : les destinataires précédemment servis ne sont pas notifiés une seconde fois ; TTL propre au chauffeur ; offres expirées écartées ; envois regroupés par lots de six.
- Écran chauffeur : utilise l’émission de l’offre comme identité stable ; le passage à la générale ne redémarre pas la sonnerie du proche ni son délai.
- Point de rappel authentifié `/api/public/jobs/dispatch-window` : vérifie les entrées, refuse les appels non autorisés, ignore les rappels obsolètes et refuse les rappels trop tôt. **Préparé, non planifié.**
- Ancien test Apple corrigé : il attendait `fr.strasdrive.app`, alors que l’app utilise déjà `fr.strasdrive.ios`. Aucun changement d’identifiant de l’app ni de présentation/son des notifications.

## Tests réellement exécutés

Commande :

```sh
RUN_DISPATCH_DATABASE_TESTS=1 bunx vitest run \
  src/test/dispatch-database.test.ts \
  src/test/dispatch-windows.test.ts \
  src/test/vtc-dispatch.test.ts \
  src/test/vtc-push.test.ts \
  src/test/vtc-trip-prefs.test.ts \
  src/test/vtc-classes.test.ts \
  src/test/live-activity-server.test.ts \
  src/test/driver-global-offers.test.tsx \
  src/test/ios-configuration.test.ts \
  src/test/account-mode.test.ts \
  src/test/vtc-server-authorization.test.ts \
  src/test/private-client-policy.test.ts --maxWorkers=2
```

**Résultat final : 134 tests réussis, 12 fichiers, aucun échec.**

| Fichier de tests | Réussis | Nature |
| --- | ---: | --- |
| dispatch-windows | 25 | Règles temporelles et notifications, horloge simulée |
| dispatch-database | 8 | Appels réels en lecture à la fonction SQL appliquée |
| driver-global-offers | 8 | Comportement React avec événements simulés |
| vtc-dispatch | 32 | Non-régression du dispatch antérieur et des priorités |
| vtc-push | 7 | Construction des notifications et sélection des destinataires |
| vtc-trip-prefs | 7 | Préférences |
| vtc-classes | 8 | Gammes et éligibilité |
| live-activity-server | 7 | Envois simulés, aucun push physique réel |
| ios-configuration | 5 | Configuration iOS |
| account-mode | 8 | Séparation des modes de compte |
| vtc-server-authorization | 15 | Contrôles d’autorisation automatisés |
| private-client-policy | 4 | Politique des clients privés |

### Détail des 25 nouveaux tests temporels

1. Plusieurs prioritaires reçoivent ensemble 45 s.
2. Prioritaire autorisé à 44 999 ms, refusé à 45 000 ms.
3. Sans prioritaire, tous les proches ont 10 s.
4. Refus de tous les prioritaires : transition immédiate.
5. Prioritaire déjà servi : pas de nouvelle notification à la générale.
6. Proche autorisé avant +3 s ; général non encore autorisé.
7. Aucun passage général à 2 999 ms ; passage à 3 000 ms.
8. Proches et généraux peuvent accepter entre +3 s et +10 s.
9. Proche interdit exactement à +10 s ; général encore autorisé.
10. Général autorisé à 12 999 ms et interdit à 13 000 ms ; `no_drivers`.
11. Aucun second push aux proches à +3 s.
12. Même date d’expiration proche ; 7 s restantes à +3 s.
13. Tous les proches refusent à +1 s : générale immédiate, fin à +11 s.
14. Un seul proche refuse : pas de passage prématuré.
15. Aucun proche : générale directe de 10 s.
16. Aucun éligible : `no_drivers`.
17. Chauffeurs ayant refusé : aucune réoffre.
18. Rappel tardif à +6 s : générale conserve sa fin à +13 s.
19. Rappel à +14 s : fermeture, aucune nouvelle fenêtre.
20. Déplacement après expiration : l’offre proche ne renaît pas.
21. Course acceptée : toutes les autres offres sont fermées dans les règles.
22. Prochaine échéance calculée depuis les données persistées, indépendamment de l’écran.
23. Favori privé et mode Destination : 45 s conservées.
24. TTL proches/généraux à +3 s : 7 s/10 s ; son classique conservé.
25. Course non versionnée : durée antérieure conservée, aucune activation implicite.

### Huit tests SQL réels, sans modification de données

- Proche autorisé à 9,999 s et refusé à 10 s.
- Général autorisé à 12,999 s et refusé à 13 s.
- Général refusé avant son émission à 3 s.
- Offre déjà refusée : rejet.
- Offre manquante : rejet.
- Offre sans expiration : rejet.

Ces tests appellent la fonction utilisée par le déclencheur d’attribution. Ils **ne constituent pas un test de deux acceptations simultanées sur une course réelle**.

### Écran et accès HTTP

Le test React ajouté reçoit une offre proche de 10 s puis sa mise à jour générale à +3 s : une seule sonnerie, même échéance, bouton affichant 7 s restantes, fermeture à +10 s. Événements et appels réseau simulés.

Deux appels HTTP réels au nouveau point de rappel, sur l’aperçu local : sans session et avec jeton invalide, **401 dans les deux cas**. Aucun traitement de course autorisé par ces appels.

### Autres contrôles

- Dernière compilation automatique vérifiée : **build OK**.
- `npm run check:pricing` réellement exécuté : **échec préexistant sur `src/lib/vtc-routing.js`**, fichier non modifié par cette demande. Aucune empreinte de protection n’a été réécrite pour masquer cet échec. Il ne faut pas présenter ce contrôle comme réussi.
- Métadonnées de l’accueil et de la page chauffeur vérifiées ; aucun changement de présentation des pages.

## Non vérifié / blocages restants

- Envoi automatique à +3 s avec toutes les applications fermées : **non disponible dans le choix retenu**, nouvelle version non activée.
- Livraison et chronologie sur de vrais appareils iPhone/Android en arrière-plan : **non testées**.
- Deux chauffeurs acceptant simultanément la même course réelle : **non testé de bout en bout** ; protections transactionnelles conservées et nouveau contrôle SQL ajouté.
- Attribution complète depuis une réservation réelle jusqu’à la relecture des deux écrans : **non testée**, car la nouvelle version n’est pas activée.
- Le point de rappel n’a pas de planificateur actif ; aucune garantie de +3 s n’est annoncée.
- Contrôle d’intégrité tarifaire : échec préexistant mentionné ci-dessus.

## SQL et activation

Les deux migrations ont déjà été appliquées à Lovable Cloud :

1. `drizzle/migrations/0026_prepare_individual_dispatch_windows.sql`
2. `drizzle/migrations/0027_validate_individual_dispatch_deadlines.sql`

**Aucun SQL n’est à recopier pour les appliquer une deuxième fois.** Leur contenu exact figure ci-dessous pour consultation. Ne pas versionner manuellement les courses actives pour contourner la limite du déclencheur automatique.


### 0026_prepare_individual_dispatch_windows.sql

```sql
ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS dispatch_windows jsonb;
COMMENT ON COLUMN public.rides.dispatch_windows IS 'Versioned individual offer windows. NULL retains legacy dispatch; version 2 requires a verified durable delayed dispatcher before activation.';
CREATE OR REPLACE FUNCTION public.guard_individual_dispatch_acceptance() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE offer jsonb;
BEGIN
  IF OLD.status = 'searching' AND NEW.status = 'accepted' AND COALESCE(OLD.dispatch_windows->>'version','') = '2' AND OLD.dispatch_phase IN ('priority','nearest','broadcast') THEN
    offer := OLD.dispatch_windows->'offers'->NEW.driver_id::text;
    IF NEW.driver_id IS NULL OR offer IS NULL OR NEW.driver_id = ANY(OLD.declined)
       OR (offer->>'issuedAt')::timestamptz > clock_timestamp()
       OR (offer->>'expiresAt')::timestamptz <= clock_timestamp() THEN
      RAISE EXCEPTION 'Cette demande n’est plus disponible';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_individual_dispatch_acceptance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_individual_dispatch_acceptance() TO service_role;
CREATE TRIGGER guard_individual_dispatch_acceptance BEFORE UPDATE ON public.rides FOR EACH ROW EXECUTE FUNCTION public.guard_individual_dispatch_acceptance();
```

### 0027_validate_individual_dispatch_deadlines.sql

```sql
CREATE OR REPLACE FUNCTION public.individual_dispatch_offer_open(_windows jsonb, _driver uuid, _declined uuid[], _now timestamptz) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT COALESCE(_driver IS NOT NULL AND NOT (_driver = ANY(COALESCE(_declined, '{}'::uuid[])))
 AND (_windows->'offers'->_driver::text->>'issuedAt')::timestamptz <= _now
 AND (_windows->'offers'->_driver::text->>'expiresAt')::timestamptz > _now, false);
$$;
REVOKE ALL ON FUNCTION public.individual_dispatch_offer_open(jsonb,uuid,uuid[],timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.individual_dispatch_offer_open(jsonb,uuid,uuid[],timestamptz) TO service_role;
CREATE OR REPLACE FUNCTION public.guard_individual_dispatch_acceptance() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF OLD.status = 'searching' AND NEW.status = 'accepted' AND COALESCE(OLD.dispatch_windows->>'version','') = '2' AND OLD.dispatch_phase IN ('priority','nearest','broadcast') THEN
   IF NOT public.individual_dispatch_offer_open(OLD.dispatch_windows, NEW.driver_id, OLD.declined, clock_timestamp()) THEN
     RAISE EXCEPTION 'Cette demande n’est plus disponible';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
```

## Liste exacte des fichiers modifiés ou créés

- `docs/lovable/dispatch-overlap-report.md`
- `drizzle.config.ts`
- `drizzle/migrations/0026_prepare_individual_dispatch_windows.sql`
- `drizzle/migrations/0027_validate_individual_dispatch_deadlines.sql`
- `drizzle/migrations/meta/0026_snapshot.json`
- `drizzle/migrations/meta/0027_snapshot.json`
- `drizzle/migrations/meta/_journal.json`
- `roadmap.md`
- `src/components/driver/DriverIncomingOffer.jsx`
- `src/integrations/supabase/types.ts`
- `src/lib/AGENTS.md`
- `src/lib/dispatch-windows.js`
- `src/lib/vtc-dispatch.js`
- `src/lib/vtc-push.js`
- `src/lib/vtc-push.server.js`
- `src/lib/vtc.server.js`
- `src/routeTree.gen.ts`
- `src/routes/api/public/jobs/dispatch-window.ts`
- `src/test/dispatch-database.test.ts`
- `src/test/dispatch-windows.test.ts`
- `src/test/driver-global-offers.test.tsx`
- `src/test/live-activity-server.test.ts`

Les migrations, instantanés, types et arbre de navigation ont été générés par les outils du projet. La mémoire des règles de dispatch a aussi été mise à jour, hors dépôt.
