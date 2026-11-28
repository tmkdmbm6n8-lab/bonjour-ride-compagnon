# Mise en service du Mode Destination

Appliquer [la migration SQL](../../drizzle/migrations/0028_driver_destination_mode.sql) sur Supabase, puis publier le serveur et l’interface. La migration crée l’état privé par compte chauffeur, le quota, les contrôles d’attribution et la phase `destination`. Le quota est calculé sur la date de Paris et se renouvelle à minuit, en heure d’été comme en heure d’hiver. Une destination active peut rester en place après minuit. Elle est effacée à la désactivation ou quand une position GPS est signalée à 300 m ou moins.

La distribution utilise la dernière position reçue du chauffeur. Le calcul géographique filtre les trajets incompatibles, puis Google Routes vérifie l’approche, le trajet direct et le trajet restant. Une approche routière de plus de 5 km ou un détour de plus de 4 km exclut la priorité. Sur les trajets plus courts, les seuils sont proportionnels à la distance directe. Une indisponibilité du calcul d’itinéraire laisse la course dans la distribution classique.

## Reprise des offres en arrière-plan

Configurer une tâche toutes les cinq secondes qui fait un POST authentifié sur `/api/public/jobs/destination-offers`. L’endpoint utilise la même authentification que les autres tâches Lovable (`LOVABLE_CRON_SECRET`). Le contrôle d’acceptation applique l’échéance des 45 secondes en base. La tâche reprend la distribution au prochain passage, même en l’absence de clients actifs. Les demandes de refus, de désactivation et de mise hors ligne déclenchent aussi une reprise côté serveur. La tâche fait avancer les phases classiques suivantes pour les courses passées par Destination.

Exemple à exécuter dans Supabase avec `pg_cron`, `pg_net` et Vault disponibles. Stocker dans Vault `strasdrive_destination_job_url` (l’URL complète de l’endpoint déployé) et `strasdrive_lovable_cron_secret` (la valeur du secret serveur). Le nom de tâche permet de l’actualiser sans la dupliquer.

```sql
SELECT cron.schedule(
  'strasdrive-destination-offers',
  '5 seconds',
  $job$
    SELECT net.http_post(
      url := endpoint.decrypted_secret,
      headers := jsonb_build_object('Authorization', 'Bearer ' || credential.decrypted_secret)
    )
    FROM vault.decrypted_secrets AS endpoint
    CROSS JOIN vault.decrypted_secrets AS credential
    WHERE endpoint.name = 'strasdrive_destination_job_url'
      AND credential.name = 'strasdrive_lovable_cron_secret';
  $job$
);
```

Vérifier le statut HTTP du job et son comportement sur une course de test avec le passager et les chauffeurs en arrière-plan.

## Applications mobiles

Les conteneurs Capacitor doivent être reconstruits et ouverts une fois par le chauffeur pour s’assurer que le jeton push est enregistré et que le canal Android existe. Le serveur utilise la configuration APNs existante et le canal Android `destination_offers_gold` via FCM. Vérifier que la configuration serveur APNs correspond à l’environnement de signature de l’app (sandbox pour Debug, production pour Release) et que le projet Android de distribution possède sa configuration Firebase. Sur iOS, le titre et le son distinguent l’alerte système. La couleur de sa présentation est contrôlée par iOS.

Avec deux comptes chauffeurs éligibles, vérifier une notification Destination sur un écran verrouillé, un seul téléphone ciblé pendant la priorité, puis la reprise classique après un refus et une expiration. Vérifier les autorisations système, le son Gold sur un téléphone iOS et Android et le son classique lors d’une course ordinaire. Sur le Web, la même alerte interne est accessible depuis tous les onglets chauffeur pendant que le site est ouvert.
