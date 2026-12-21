# Client absent : clôture toujours possible, sans argent quand la compensation est désactivée

## Ce que j'ai pu vérifier, et ce qui reste à vérifier

- La base de données est actuellement **en pause** : je n'ai pas pu lire la version réellement installée de `cancel_ride_no_show`, ni les valeurs de `cancellation_settings`.
- La seule copie disponible dans le projet (`docs/lovable/no-show-cancellation.sql`) ne lit pas `cancellation_settings`. Elle renvoie « Compensation indisponible pour cette course » quand la course n'est pas au statut « arrivé », est une course test, est payée en espèces, ou quand moins de 7 minutes se sont écoulées depuis l'arrivée. Je ne peux pas confirmer que c'est bien cette version qui tourne en base.
- La fonction n'apparaît dans aucune migration du projet ; elle existe en base (elle figure dans les types générés) avec la signature `(_ride uuid, _driver uuid)` et ne renvoie rien (`void`).
- `cancellation_settings` contient bien `compensation_enabled`, `finance_enabled` et `live_authorized`.

La cause exacte du blocage sera donc confirmée à l'étape 2, avant toute modification.

## Étapes

1. **Réactiver la base** (elle est en pause), puis attendre qu'elle réponde.
2. **Lire la fonction installée** (`pg_get_functiondef`), ses droits, et la ligne de `cancellation_settings`. Identifier précisément quelle condition déclenche « Compensation indisponible pour cette course ». Si la version en base diffère de ce plan au point de changer la correction, je m'arrête et je te le signale avant d'écrire quoi que ce soit.
3. **Remplacer uniquement `cancel_ride_no_show`** par `CREATE OR REPLACE`, en repartant mot pour mot de la version installée et en ne changeant que la branche de refus :
   - Contrôles conservés, inchangés : la course existe et appartient au chauffeur (sinon « Course non autorisée ») ; une course déjà clôturée pour client absent ne refait rien ; la course doit être au statut « arrivé » et le délai d'attente actuel après l'arrivée doit être écoulé.
   - Compensation active et course éligible : code actuel strictement identique (mêmes montants, même commission, mêmes écritures, mêmes champs).
   - Compensation indisponible (désactivée dans les réglages, ou course non éligible à la compensation) : la course passe au même statut annulé avec le même motif `rider_no_show`, l'offre est vidée comme aujourd'hui, **aucune écriture de portefeuille, aucun frais, aucune compensation**. Les champs de montant sont enregistrés à 0.
   - Même signature, même type de retour, `SECURITY DEFINER`, `search_path = public`, exécution retirée à public/anon/authenticated et accordée au seul service role.
4. **Vérifier** : relire la définition et les droits installés ; confirmer que `finance_enabled`, `live_authorized` et les autres indicateurs ont les mêmes valeurs qu'à l'étape 2 ; confirmer que la clé publique est refusée. Si possible, exercer les deux cas sur une course fictive dans une transaction annulée ; sinon je te dirai clairement que les cas n'ont pas été exécutés.
5. **Te répondre** avec ce que la fonction fait et renvoie dans les deux cas.

## Ce qui ne change pas

- `src/lib/vtc.server.js`, les fichiers du dispatch et tout autre code applicatif.
- Toute autre fonction, toute autre table, les montants, les indicateurs financiers.
- `docs/lovable/no-show-cancellation.sql` reste tel quel (il ne sera donc plus le reflet exact de la base).

## Points à valider

- **Délai et statut conservés** : même sans compensation, le chauffeur doit être « arrivé » et avoir attendu le délai actuel avant de déclarer l'absence. Dis-le-moi si tu veux au contraire une clôture possible sans délai.
- **Courses en espèces et courses test** : si la version installée les refuse aussi, elles seront clôturées sans argent de la même façon, puisqu'elles bloquent le chauffeur de la même manière. Dis-le-moi si tu veux limiter la correction au seul réglage désactivé.

## Détails techniques

- La fonction renvoie `void` aujourd'hui ; changer le type de retour obligerait à la supprimer puis la recréer, donc je le garde. Le résultat se lit dans `rides.fare` (`cancellationReason`, `cancellationFee`, `cancellationDriverEarnings`, `cancellationCommission`).
- Le code appelant libère déjà l'empreinte de carte après l'appel ; rien à changer de ce côté.
- L'outil de migration crée forcément un fichier sous `drizzle/migrations/` et peut régénérer `src/integrations/supabase/types.ts` (sans différence attendue, la signature étant identique). Ce sont les seuls fichiers touchés.
