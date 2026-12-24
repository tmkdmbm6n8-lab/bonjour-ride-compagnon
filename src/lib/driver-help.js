/** Questions rangées par sujet (page Assistance) ; les quatre premières servent aussi à la fenêtre « ? ». */
export const DRIVER_TOPICS = [
  ["Mes gains", "wallet", [
    ["Quand sont versés mes gains ?", "Chaque lundi, automatiquement et gratuitement, sur votre compte bancaire."],
    ["Puis-je être payé avant lundi ?", "Oui, à partir de 10 € : Menu, Portefeuille & Virements, « Sans attendre lundi ». Les frais s’affichent avant d’envoyer, et l’équipe valide la demande."],
    ["Où voir le détail d’une course ?", "Dans Revenus, touchez « Dernière course » : prix, commission et gain de chaque course."],
  ]],
  ["Les courses", "route", [
    ["Comment sont attribuées les courses ?", "Chaque course est proposée aux chauffeurs disponibles selon plusieurs critères, comme la distance jusqu'au client, la gamme du véhicule, leurs préférences et le partage des courses. Elle reste ouverte 15 secondes et le premier qui accepte la prend. Refuser ne vous pénalise jamais. Pour que chacun ait sa part, un chauffeur qui gagne nettement plus par heure en ligne que les autres peut laisser passer son tour. Si une attribution vous semble injuste, écrivez-nous : une personne la réexamine."],
    ["Où est ma feuille de route ?", "Dès qu’une course est acceptée et jusqu’à sa fin, touchez le bouton blanc avec un document, à gauche de la carte."],
    ["À quoi sert le Mode Destination ?", "Deux fois par jour, vous recevez les courses qui vont vers votre maison ou l’endroit choisi. Touchez l’épingle en haut à droite de l’accueil."],
  ]],
  ["Les espèces", "cash", [
    ["Puis-je refuser les espèces ?", "Oui, à tout moment : touchez le billet en haut à droite de l’accueil, ou Menu, Préférences de course."],
    ["Comment est prise la commission ?", "Le client vous paie toute la course. La commission est retirée de votre solde, puis reprise sur vos courses payées par carte."],
  ]],
  ["Mes documents", "documents", [
    ["Combien de temps prend la vérification ?", "L’équipe vérifie chaque document à la main. Le point passe du gris au vert dès qu’il est validé."],
    ["Un document expire, que faire ?", "Il remonte dans « À faire » en haut de la page Documents, un mois avant la date. Touchez « Renouveler » et envoyez le nouveau."],
    ["Je change de voiture, que faire ?", "Menu, Véhicules, « Ajouter un véhicule ». Vous gardez l’actuelle pendant la vérification."],
  ]],
];

// Mêmes textes que les apps iPhone et Android (NativeExtraViews.swift, Menu.kt).
export const DRIVER_FAQ = [
  ["Comment fonctionne l'attribution des courses ?", "Chaque course est proposée aux chauffeurs disponibles selon plusieurs critères, comme la distance jusqu'au client, la gamme du véhicule, leurs préférences et le partage des courses. Elle reste ouverte 15 secondes et le premier qui accepte la prend. Vous pouvez accepter depuis la notification, ou refuser sans aucune pénalité. Pour que chacun ait sa part, un chauffeur qui gagne nettement plus par heure en ligne que les autres peut laisser passer son tour. Votre position doit être à jour pour recevoir des courses. Si une attribution vous semble injuste, demandez à l'assistance : une personne la réexamine."],
  ["Puis-je refuser les paiements en espèces ?", "Oui, utilisez le bouton Billet en haut à droite pour désactiver ou réactiver les courses en espèces à tout moment."],
  ["Où trouver ma feuille de route ?", "Dès qu'une course est acceptée et jusqu'à sa fin, touchez le bouton blanc avec un document, à gauche de la carte."],
  ["Quand sont versés mes gains ?", "Les virements automatiques sont émis chaque lundi à minuit directement sur votre compte bancaire."],
];

export const DRIVER_SAFETY = [
  ["Que faire si…", [
    ["J’ai un accident", "1. Arrêtez-vous, allumez les feux de détresse et mettez tout le monde à l’abri.\n2. S’il y a un blessé, appelez le 112 et ne le déplacez pas.\n3. Remplissez un constat et prenez des photos.\n4. Prévenez votre assureur, puis écrivez-nous avec « Signaler »."],
    ["Un client est agressif", "Ne répondez pas à la provocation. Arrêtez-vous dans un endroit éclairé et fréquenté, puis demandez-lui de descendre. En cas de menace, sortez du véhicule si vous le pouvez et appelez le 17. Signalez-nous ensuite la course."],
    ["Un objet a été oublié", "Gardez-le en lieu sûr et signalez-le-nous avec l’heure de la course : nous ferons le lien avec le client. N’utilisez jamais le téléphone ou les papiers trouvés."],
    ["Je me sens fatigué", "Passez hors ligne et faites une pause. Sur un long trajet, arrêtez-vous au moins toutes les 2 heures. Une course refusée ne vous pénalise pas."],
  ]],
  ["Les bons réflexes", [
    ["Avant la course", "Vérifiez le prénom du client avant qu’il monte. Contrôlez les ceintures, les pneus et la propreté du véhicule. Réglez le GPS à l’arrêt."],
    ["Pendant la course", "Ceinture pour tous, téléphone sur son support, limitations respectées. Les enfants de moins de 10 ans voyagent à l’arrière, si possible dans un siège adapté à leur taille."],
    ["Après la course", "Déposez le client dans un endroit sûr, côté trottoir. Regardez la banquette arrière avant de repartir et terminez la course dans l’app."],
  ]],
  ["Charte du chauffeur", [
    ["Respect et accueil", "Aucune discrimination : origine, religion, handicap, genre ou destination. Un chien guide ou d’assistance est toujours accepté. Le numéro et l’adresse d’un client ne servent qu’à la course."],
    ["Tolérance zéro", "Alcool, stupéfiants, violence, harcèlement ou prêt de votre compte à une autre personne : votre compte peut être suspendu."],
    ["Règles VTC", "Réservation obligatoire avant chaque prise en charge : pas de maraude, même si on vous fait signe. Carte professionnelle, macaron, assurance et justificatif de réservation à présenter en cas de contrôle. Pendant la course, votre feuille de route s'ouvre avec le bouton blanc sur la carte."],
  ]],
];
