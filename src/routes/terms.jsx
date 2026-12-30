import { createFileRoute } from "@tanstack/react-router";
import PublicLayout from "@/components/PublicLayout";
import { COMPANY, LEGAL_UPDATED_LABEL } from "@/lib/legal";
import { EARLY_PAYOUT_FEE } from "@/lib/vtc-payouts";
import {
  DRIVER_MIN_NET_PER_RIDE,
  DRIVER_MIN_NET_PER_HOUR,
  DRIVER_MIN_NET_PER_KM,
  DEFAULT_PRICING,
  formatEuro,
} from "@/lib/vtc-pricing";

const linkStyle = { fontWeight: 600, color: "var(--text)" };

function TermsPage() {
  return (
    <article className="prose-page">
      <h1>Conditions générales d’utilisation</h1>
      <p className="updated">Dernière mise à jour : {LEGAL_UPDATED_LABEL}</p>

      <p>
        {" "}
        Les présentes conditions générales d’utilisation (« Conditions ») régissent l’utilisation de StrasDrive, service
        édité par {COMPANY.legalName} (voir les{" "}
        <a href="/mentions-legales" style={linkStyle}>
          mentions légales
        </a>
        ). Elles s’appliquent aux passagers et aux chauffeurs. Vous les acceptez en cochant la case prévue lors de la
        création de votre compte.{" "}
      </p>

      <h2>1. Le service</h2>
      <p>
        {" "}
        StrasDrive est une centrale de réservation de VTC (articles L3142-1 et suivants du Code des transports). Elle
        met en relation des passagers avec des chauffeurs VTC indépendants, calcule le prix de la course avant la
        réservation, gère le paiement (carte bancaire ou espèces) et le suivi de la course. Le transport est réalisé par
        un exploitant VTC indépendant. Le rôle de mise en relation de StrasDrive ne supprime pas les responsabilités que
        la loi impose à une centrale de réservation. Toute course est réservée à l’avance via l’application : un
        chauffeur VTC ne peut pas être hélé dans la rue.{" "}
      </p>

      <h2>2. Comptes</h2>
      <ul>
        <li>Vous devez être majeur, fournir des informations exactes et garder vos identifiants confidentiels.</li>
        <li>Un seul compte par personne. Votre adresse e-mail doit être confirmée avant la première connexion.</li>
        <li>
          Vous pouvez télécharger vos données ou demander la suppression de votre compte à tout moment depuis votre
          profil.
        </li>
      </ul>

      <h2>3. Prix, réservation et annulation (passagers)</h2>
      <ul>
        <li>
          Le prix total TTC de la course est affiché avant la réservation, pour chaque gamme. Il est calculé à partir
          d’un prix de base, de la distance et de la durée estimée, avec un minimum par catégorie. Le supplément Pet est
          ajouté après application du minimum ; il est compris dans le prix affiché. Le prix annoncé peut être complété par les frais d’attente à la
          prise en charge indiqués avant la réservation.
        </li>
        <li>
          Le barème ne comporte aucune majoration automatique liée à la demande. Si le prix calculé est un montant
          entier en euros, une réduction de 0,02 € est appliquée avant la confirmation, sous réserve de préserver les
          minimums de rémunération configurés pour les chauffeurs. Un prix comportant déjà des centimes reste inchangé.
          Les frais de réservation sont nuls.
        </li>
        <li>
          L’attente commence lorsque le chauffeur confirme son arrivée au point de prise en charge et s’arrête au
          démarrage de la course. Les deux premières minutes sont gratuites. Au-delà, le supplément est calculé à la
          seconde à raison de 0,72 €/min pour Go et de 0,98 €/min pour Confort et XL, dans la limite de cinq minutes
          facturées. Pour Pet, le tarif dépend de la
          catégorie du véhicule affecté. Pour une course payée par carte, le supplément est réglé avec le paiement par
          carte.
        </li>
        <li>
          Si le passager est absent sept minutes après l’arrivée du chauffeur, celui-ci peut annuler la course. Pour les
          courses payées par carte, des frais d’absence sont alors retenus sur le montant payé. Pour les courses en
          espèces, StrasDrive verse le dédommagement au chauffeur et les mêmes frais (d’absence ou d’annulation après
          arrivée) sont inscrits au solde impayé du passager, à régler par carte avant toute nouvelle commande.
        </li>
        <li>
          Pour une course payée par carte, les frais d’annulation passent à la moitié du prix prévu si le trajet prévu
          est de 10 km ou plus (ou si le chauffeur a parcouru plus de 10 km vers le lieu de prise en charge). Cette
          règle s’applique si le passager annule ou si le chauffeur annule après sept minutes d’absence.
        </li>
        <li>
          En dehors du cas d’approche de plus de 10 km décrit ci-dessus, l’annulation est gratuite tant que le chauffeur
          n’est pas arrivé au point de prise en charge. Après son arrivée, des frais d’annulation de {formatEuro(3)}{" "}
          sont débités, dont {formatEuro(2.76)} reversés au chauffeur.
        </li>
        <li>
          Au départ, le passager communique au chauffeur un code PIN à usage unique. Ne montez jamais dans un véhicule
          qui ne correspond pas à celui affiché.
        </li>
        <li>
          Les contrats de transport de passagers relèvent de l’exclusion prévue à l’article L221-2, 9°, du Code de la
          consommation. Le délai général de rétractation de quatorze jours ne s’applique donc pas à la course ; les
          règles d’annulation indiquées ici restent applicables.{" "}
        </li>
      </ul>

      <h2>4. Paiement</h2>
      <ul>
        <li>
          Les passagers paient leur course soit par carte bancaire au moment de la commande, soit en espèces au
          chauffeur. Le portefeuille StrasDrive est réservé aux chauffeurs (gains, commissions et virements). Les
          paiements par carte passent par notre prestataire Stripe : StrasDrive ne voit ni ne conserve votre numéro de
          carte.
        </li>
        <li>
          Le prix payé par carte est réglé définitivement à la fin de la course. Chaque course figure dans votre
          historique.
        </li>
        <li>
          Vous pouvez aussi choisir de payer en espèces au moment de la réservation : vous remettez alors le prix
          annoncé directement au chauffeur à la fin de la course. La commission StrasDrive est alors déduite du
          portefeuille du chauffeur. Pour une course payée en espèces, en cas d’absence du passager ou d’annulation par
          le passager après l’arrivée du chauffeur, StrasDrive verse le dédommagement au chauffeur et les frais
          correspondants sont inscrits au solde impayé du passager, à régler par carte avant toute nouvelle commande.
        </li>
      </ul>

      <h2>5. Chauffeurs</h2>
      <p>
        Découvrir présente les horaires disponibles publiés par les sources gratuites de transport. Les horaires prévus
        et le suivi en temps réel sont distingués ; une information absente ou périmée n’est pas présentée comme
        confirmée. Le signal de retour potentiel indique une arrivée de vol compatible avec la fin estimée de la course
        et la proximité de l’aéroport ; il ne garantit ni client, ni réservation, ni revenu. Les durées affichées dans
        Revenus correspondent aux courses terminées et à leur approche enregistrée, pas au temps total de connexion hors
        course.
      </p>
      <p>
        Le bouton « Feuille de route » donne accès au justificatif électronique de réservation préalable pour la course attribuée au
        chauffeur. Pour les réservations immédiates, l’heure de prise en charge souhaitée correspond à l’heure de la
        commande enregistrée. Le chauffeur renseigne l’identité et les coordonnées de l’exploitant ; les numéros SIREN
        et REVTC sont issus de ses documents approuvés. Le justificatif indique les informations manquantes et ne peut
        être téléchargé tant qu’il est incomplet. Le chauffeur vérifie les informations et présente le justificatif lors
        d’un contrôle. Une course fictive ne produit pas de justificatif de transport réel.
      </p>
      <ul>
        <li>
          Le chauffeur exerce en indépendant. Il doit détenir une carte professionnelle VTC valide, être inscrit au
          registre des exploitants VTC, disposer d’un véhicule conforme et d’une assurance couvrant le transport de
          personnes à titre onéreux. Son compte est activé après vérification par StrasDrive des documents suivants :
          pièce d’identité, permis B de plus de 3 ans, carte professionnelle VTC, immatriculation de l’entreprise (Kbis,
          RNE ou SIRENE de moins de 3 mois), inscription au registre VTC, carte grise, assurance transport de personnes
          à titre onéreux, responsabilité civile professionnelle, signalétique VTC et attestation de vigilance URSSAF de
          moins de 6 mois (plus le contrôle technique si le véhicule y est soumis). Le chauffeur tient ces documents à
          jour : un document expiré ou refusé l’empêche de passer en ligne jusqu’à son remplacement.
        </li>
        <li>
          Le chauffeur choisit librement ses horaires : il se connecte et se déconnecte quand il le souhaite. Avant
          d’accepter une course, il voit le lieu de prise en charge, la destination, la distance, la durée et sa
          rémunération. Il peut refuser une course sans pénalité (article L7342-8 du Code du travail). Pour être en
          ligne, il autorise l’application à envoyer sa position même en arrière-plan (localisation « Toujours » ou
          absence de restriction de batterie), afin que chaque chauffeur en ligne soit traité de la même façon ; aucune
          position n’est envoyée hors ligne.
        </li>
        <li>
          Commission de la plateforme : {DEFAULT_PRICING.economy.platformCommission} % du prix de la course. Le reste
          revient au chauffeur.
        </li>
        <li>
          StrasDrive Gold donne accès au QR code d’invitation, à la liste active de clients privés et à la mise en avant
          du chauffeur auprès de ses clients. Le prix TTC par mois et l’essai offert éventuel sont affichés sur la page
          Gold avant toute souscription. L’abonnement est renouvelé chaque mois et peut être résilié à tout moment.
          Souscrit dans l’application iPhone, il est facturé par Apple, au prix affiché par l’App Store, et se gère dans
          les réglages du compte Apple. Une résiliation programmée prend
          effet à la fin de la période en cours. La commission
          standard est de 10 %. Avec un abonnement Gold payant actif, elle passe à 5 % sur les courses ordinaires. Gold
          payant actif donne droit à 0 % sur les courses avec les propres
          clients privés du chauffeur.
        </li>
        <li>
          Les gains du chauffeur sont conservés sur son solde StrasDrive et virés automatiquement sur son compte
          bancaire chaque semaine, dans la nuit de dimanche à lundi à minuit (heure de Paris), sans frais. Le virement
          bancaire passe par Stripe, une fois les coordonnées bancaires du chauffeur vérifiées.
        </li>
        <li>
          Le chauffeur peut demander un retrait anticipé d’au moins 10 € (montant total débité, frais inclus). Les frais,
          déduits du montant demandé, sont de 1 % du montant (0,50 € au moins) plus 0,50 €, soit{" "}
          {formatEuro(EARLY_PAYOUT_FEE)} au minimum ; leur montant exact est affiché avant la demande. La demande ne débite pas le solde
          : le débit et le lancement du virement interviennent uniquement après validation de l’administration. Une
          demande refusée avant validation ne débite rien. Une seule demande peut être en attente ou en traitement à la
          fois.
        </li>
        <li>
          Pour une course payée en espèces, la commission due à StrasDrive est inscrite au débit du solde du chauffeur
          et reprise automatiquement sur ses courses suivantes payées par carte bancaire, avant tout virement.
        </li>
      </ul>

      <h2>6. Rémunération minimale des chauffeurs</h2>
      <p> Les paramètres de suivi de la rémunération nette chauffeur sont les suivants : </p>
      <ul>
        <li>{formatEuro(DRIVER_MIN_NET_PER_RIDE)} nets par course, quelle que soit la distance ou la durée ;</li>
        <li>{formatEuro(DRIVER_MIN_NET_PER_HOUR)} nets par heure d’activité, temps d’approche compris ;</li>
        <li>{formatEuro(DRIVER_MIN_NET_PER_KM)} net par kilomètre parcouru.</li>
      </ul>
      <p>
        {" "}
        Ces paramètres de suivi sont distincts du barème passager. Le prix annoncé au passager reste fixe et le calcul
        ne régularise pas automatiquement les minima selon la durée réelle. Les paramètres de calcul ne valent pas
        attestation du respect de toutes les garanties applicables aux chauffeurs ; toute régularisation légalement due
        demeure à la charge de son débiteur et doit être traitée par l’exploitant. La rémunération est créditée sur le
        portefeuille du chauffeur dès la fin de la course.{" "}
      </p>

      <h2>7. Comportement</h2>
      <ul>
        <li>Respectez chauffeurs et passagers ; le harcèlement et la discrimination entraînent l’exclusion.</li>
        <li>La fraude et toute manipulation de l’attribution ou des prix sont interdites.</li>
        <li>Les notes et messages doivent être honnêtes et appropriés.</li>
      </ul>

      <h2>8. Suspension, restriction et fermeture des comptes</h2>
      <p>
        StrasDrive se réserve le droit de restreindre, de suspendre temporairement ou de résilier définitivement le
        compte d’un chauffeur ou d’un passager en cas de fraude, de suspicion raisonnablement étayée de fraude,
        d’utilisation abusive de la plateforme, de manquement aux obligations contractuelles ou de comportement portant
        atteinte à la sécurité des utilisateurs.
      </p>
      <p>
        Lorsque la gravité ou l’urgence de la situation le justifie, ces mesures peuvent être prises sans avertissement
        préalable, dans les limites autorisées par la réglementation applicable. StrasDrive se réserve le droit de
        préserver la confidentialité de ses méthodes de détection, de ses paramètres de sécurité et de ses mécanismes de
        lutte contre la fraude, sous réserve de ses obligations légales d’information et de motivation. L’utilisateur
        concerné peut demander le réexamen de la décision auprès du service d’assistance de StrasDrive.
      </p>
      <p>
        Un indicateur statistique d’annulations constitue une suspicion, pas une preuve certaine de fraude. Les nouveaux
        dispositifs de surveillance ne suspendent pas automatiquement le compte. Une décision administrative est motivée
        et journalisée. Les droits du chauffeur sur les revenus légitimement acquis et les droits impératifs de recours
        sont préservés. Vous pouvez demander la fermeture de votre compte depuis votre profil.
      </p>

      <h2>Projet de nouvelles conditions d’annulation — non encore en vigueur</h2>
      <p>
        Les règles suivantes sont préparées pour validation juridique et activation ultérieure. Elles ne remplacent pas
        les conditions actuellement en vigueur décrites à la section 3 tant que leur entrée en vigueur ne vous a pas été
        annoncée.
      </p>
      <ul>
        <li>
          Annulation gratuite pendant la recherche et pendant les trois premières minutes suivant l’acceptation
          effective du chauffeur ; à partir de trois minutes, frais de 7,27 €, sauf anomalie d’approche confirmée. Un
          retard seul n’ouvre pas de gratuité. Une réservation enchaînée encore en attente reste annulable gratuitement.
        </li>
        <li>
          L’arrivée doit être validée au point de prise en charge. Les deux premières minutes d’attente sont gratuites,
          les cinq suivantes payantes aux tarifs annoncés. Après sept minutes, l’absence permet l’annulation chauffeur ;
          pour un trajet client d’au moins 10 km, la base de dédommagement est de 50 % du prix de course, sans plafond
          ajouté.
        </li>
        <li>
          Les sommes dues pour une course carte sont traitées par le prestataire bancaire : capture du montant
          admissible ou remboursement partiel d’un paiement déjà encaissé. Aucun solde fictif débiteur du passager ne
          remplace ce traitement. Pour une course espèces, le dédommagement admissible est financé par StrasDrive et non
          présenté comme encaissé auprès du client ; en cas d’absence du passager, ce montant devient un solde impayé du
          passager, qui bloque les nouvelles commandes jusqu’à son règlement par carte.
        </li>
        <li>
          Pour une course espèces d’au moins 10 km, le chauffeur arrivé peut demander le paiement intégral avant
          démarrage et signaler le refus du passager sans dédommagement spécifique. S’il transporte sans paiement
          préalable et qu’un impayé survient à destination, aucune prise en charge volontaire de cet impayé n’est prévue
          ; les obligations légales et responsabilités impératives demeurent applicables.
        </li>
      </ul>

      <h2>9. Responsabilité</h2>
      <p>
        {" "}
        StrasDrive met en œuvre les moyens nécessaires au bon fonctionnement du service. En tant que centrale de
        réservation, elle répond envers le client de la bonne exécution des obligations du contrat de transport dans les
        conditions de l’article L3142-3 du Code des transports, y compris lorsque la prestation est réalisée par un
        chauffeur partenaire. Les possibilités d’exonération sont celles prévues par ce texte. Cette responsabilité est
        distincte des obligations de l’exploitant et de ses assurances ; aucune clause ne limite les droits impératifs
        du consommateur.{" "}
      </p>

      <h2>Information sur l’attribution des courses</h2>
      <p>
        L’attribution tient compte de la disponibilité du chauffeur, de la gamme demandée, des conditions de prise en
        charge et des préférences de course compatibles. Le mécanisme donne d’abord accès au chauffeur éligible le plus
        proche, puis aux autres chauffeurs disponibles. Un mécanisme de partage équitable compare le gain par heure en ligne de la journée : un chauffeur
        qui gagne plus de 30 % de plus par heure que la moyenne des autres chauffeurs disponibles laisse
        passer la course lorsqu’un autre chauffeur peut la prendre. Il ne s’applique qu’après une heure en ligne et
        20 € de gains dans la journée ; les chauffeurs qui refusent beaucoup de propositions ne sont pas comptés dans
        la moyenne, sans pénalité pour eux. Une course peut être acceptée directement depuis la notification. La première acceptation validée par le serveur attribue la
        course. Certaines courses se terminant près d’une gare ou d’un aéroport au moment d’une arrivée peuvent être
        réservées aux chauffeurs Gold. Une arrivée ne garantit aucune réservation de retour. L’accès à la plateforme ne constitue pas
        une garantie de course ou de revenu. Les commissions applicables sont indiquées dans les
        présentes Conditions.
      </p>
      <p>
        Les notes correspondent à des courses de la plateforme ; le tableau chauffeur présente les 500 dernières notes
        au maximum avec un délai de 12 heures. Les commentaires sont anonymisés : les chauffeurs ordinaires accèdent au
        détail à partir de 50 notes et voient les commentaires positifs de 4 ou 5 étoiles, sans coordonnées des
        auteurs ; aucune note n’est présentée comme un contrôle
        indépendant. Une réclamation sur une attribution ou une note peut être adressée à l’assistance : un membre de
        l’équipe l’examine et explique la décision.
      </p>
      <h2>Réclamations et documents de course</h2>
      <p>
        Le détail d’une course dans l’historique permet de contacter l’assistance avec sa référence, de signaler un
        problème de paiement ou un objet oublié et de télécharger le récapitulatif disponible. Ce récapitulatif ne
        remplace pas une facture réglementaire de l’émetteur compétent. Une demande de facture peut être adressée à
        l’assistance. L’identité de l’émetteur, les mentions fiscales et la numérotation des factures sont distinctes du
        numéro de réservation.
      </p>
      <p>
        En cas de litige, une réclamation écrite peut être déposée via la page Contact. Après cette démarche et dans les
        conditions légales applicables, le consommateur peut saisir le médiateur désigné dans les mentions légales. Le
        signalement auprès de la DGCCRF est également accessible sur{" "}
        <a href="https://signal.conso.gouv.fr/" style={linkStyle} target="_blank" rel="noreferrer">
          SignalConso
        </a>
        .
      </p>

      <h2>10. Modifications</h2>
      <p>
        {" "}
        Toute modification importante des Conditions vous est annoncée dans l’application avant son entrée en
        vigueur.{" "}
      </p>

      <h2>11. Litiges et droit applicable</h2>
      <p>
        {" "}
        Les présentes Conditions sont soumises au droit français. En cas de litige, contactez d’abord notre service
        client via la{" "}
        <a href="/contact" style={linkStyle}>
          page de contact
        </a>
        . À défaut d’accord, vous pouvez saisir gratuitement le médiateur de la consommation indiqué dans les{" "}
        <a href="/mentions-legales" style={linkStyle}>
          mentions légales
        </a>
        , puis les tribunaux compétents.{" "}
      </p>
    </article>
  );
}

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Conditions d’utilisation · StrasDrive" },
      {
        name: "description",
        content:
          "Conditions générales d’utilisation de StrasDrive : réservation VTC, prix, paiement, chauffeurs et rémunération minimale.",
      },
      { property: "og:title", content: "Conditions d’utilisation · StrasDrive" },
      {
        property: "og:description",
        content:
          "Réservation, prix annoncés à l’avance, annulation, portefeuille chauffeur et rémunération minimale des chauffeurs StrasDrive.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <PublicLayout>
      <TermsPage />
    </PublicLayout>
  ),
});
