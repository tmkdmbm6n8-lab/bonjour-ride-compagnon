# Dette « client absent » pour les courses en espèces (base de données uniquement)

## Fonction modifiée

`public.finish_cancellation_operation(_id uuid, _lease uuid, _result jsonb)`, et elle seule.

C'est elle qui finalise une opération d'annulation et crédite le chauffeur. Pour une course en espèces, le code l'appelle avec un résultat « succeeded, financé par StrasDrive » (`processCancellationOperation` dans `cancellation.server.js`), donc toute absence en espèces passe par elle. `prepare_confirmed_ride_cancellation` et `prepare_ride_cancellation` ne font que calculer le montant et ne changent pas.

## Extrait concerné (version installée, lue en base)

```sql
IF coalesce(_result->>'status','')<>'succeeded' THEN RAISE EXCEPTION 'Paiement non confirmé'; END IF;
IF o.driver_id IS NOT NULL AND o.driver_cents>0 THEN
  PERFORM public.wallet_entry(o.driver_id,o.driver_cents::numeric/100,'cancellation_compensation',o.ride_id,'cancellation:'||o.id);
END IF;
UPDATE public.cancellation_operations SET status='succeeded', ... RETURNING * INTO o;
```

Ajout, juste après le crédit du chauffeur et avant le passage de l'opération à « succeeded » (même transaction) :

```sql
IF o.reason='no_show' AND o.payment_method='cash' AND o.amount_cents>0
   AND EXISTS(SELECT 1 FROM public.cancellation_settings WHERE id=1 AND debt_enabled)
   AND EXISTS(SELECT 1 FROM public.rides WHERE id=o.ride_id AND NOT is_test)
THEN
  INSERT INTO public.rider_debts(kind,rider_id,ride_id,environment,initial_cents,final_cents,
      captured_cents,advanced_cents,repaid_cents,status,stripe_refs)
    VALUES('no_show',o.rider_id,o.ride_id,o.environment,o.amount_cents,o.amount_cents,
      0,o.amount_cents,0,'open','[]'::jsonb)
    ON CONFLICT (ride_id) DO NOTHING;
END IF;
```

Tout le reste de la fonction est recopié à l'identique (crédit chauffeur, montants, mise à jour de la course et des statistiques, droits réservés au service role).

## Étapes

1. Une seule migration :
   - `rider_debts` : colonne `kind text not null default 'waiting_supplement'` et contrainte `kind in ('waiting_supplement','no_show')`. La table est vide aujourd'hui ; toute ligne future sans précision prend `waiting_supplement`.
   - `CREATE OR REPLACE` de `finish_cancellation_operation` avec l'ajout ci-dessus, puis rappel des droits (service role seul).
2. Vérifications : relecture de la colonne, de la contrainte, de la définition et des droits ; contrôle que tous les indicateurs de `cancellation_settings` sont inchangés (tous désactivés actuellement).
3. Compte rendu.

## Ce que j'ai vérifié en base

- `rider_debts` a déjà une contrainte unique sur `ride_id` (`rider_debts_ride_id_key`) : je m'en sers avec `ON CONFLICT (ride_id) DO NOTHING`, sans nouvel index. Double protection : la fonction s'arrête déjà dès que l'opération est « succeeded ».
- Les contraintes existantes acceptent tes valeurs : `captured + advanced = final` (0 + montant = montant) et `advanced > 0`. C'est pour cette dernière que j'ajoute `o.amount_cents>0` ; sans cela, une opération à 0 ferait échouer toute la finalisation.
- Le montant de l'opération est déjà 727 centimes, ou 50 % du prix quand le trajet fait 10 km ou plus ; il vaut 0 pour une course test.
- `apply_rider_debt_payment` et `admin_rider_debt_action` n'ont pas besoin d'être modifiées : elles ne regardent ni le type de dette ni `captured_cents`, et le reste dû est calculé sur `advanced_cents`.
- `cancellation_operations` et `rider_debts` sont vides : aucune donnée existante n'est touchée.

## Ce qui ne change pas

- Paiement du chauffeur, montants, commission, courses par carte.
- `cancel_ride_no_show` (ancien chemin, finance désactivée) : aucune dette créée par ce chemin.
- Aucun indicateur financier ; aucun fichier de code. L'outil ajoute seulement le fichier de migration et régénère le fichier de types pour la nouvelle colonne.

## Points à signaler

- **`stripe_refs = '[]'`** : je l'applique comme demandé. Les dettes existantes utilisent `{}` ; avec `[]`, un remboursement ajoute sa référence comme élément de la liste au lieu d'une clé. Rien ne casse et le code ne lit pas ce champ, mais la forme diffère entre les deux types de dette. Dis-moi si tu préfères `{}`.
- **Montant dû** : la dette est le montant total des frais (commission comprise), alors que StrasDrive n'avance au chauffeur que sa part nette. C'est ce que tu demandes ; je le note pour que ce soit explicite.
- **Dette créée seulement si l'interrupteur des impayés est allumé au moment de la finalisation**, pas au moment de la déclaration.

## Optionnel (non inclus)

Le chemin existant du supplément d'attente écrit aussi une ligne d'historique (`rider_debt_events`, type « advance ») et restreint les appareils connus du passager (`device_restrictions`). Tu ne l'as pas demandé pour l'absence, donc je ne l'ajoute pas ; le blocage des commandes par compte fonctionne sans. À ajouter sur demande.

## Limite de vérification

Tous les indicateurs étant désactivés, ce chemin ne s'exécute pas aujourd'hui. Je ne pourrai donc pas le faire tourner sur une vraie course sans activer un indicateur, ce que je ne ferai pas.
