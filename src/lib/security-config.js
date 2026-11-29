export const SECURITY_CONTROLS = {
  fakeGps: {
    label: "Fausses positions GPS",
    options: {
      serverKinematicCheck: "Rejeter les sauts GPS au-delà de 200 km/h",
      iosMock: "Refuser les positions simulées détectées par iOS",
      androidMock: "Refuser les positions fictives détectées par Android",
      developerOptions: "Refuser le passage en ligne avec les options développeur Android",
    },
  },
  deviceIntegrity: {
    label: "Intégrité de l’appareil",
    options: {
      rooted: "Refuser les signes de root Android",
      jailbroken: "Refuser les signes de jailbreak iOS",
      emulator: "Refuser les émulateurs détectés",
      vpn: "Refuser les tunnels VPN détectés",
    },
  },
  driverInertia: {
    label: "Frais d’annulation",
    options: { waiveAfterThreeMinutes: "Annulation sans frais après trois minutes d’immobilité" },
  },
  financialSafety: {
    label: "Sécurité financière",
    options: {
      preventiveCashAlert: "Envoyer un message à partir de 10 € de redevance",
      cashFareCap: "Plafond de 30 € par course en espèces",
      cashDebtLimit: "Limiter la redevance des courses en espèces à 20 €",
      blockDisposableEmails: "Bloquer les domaines d’e-mail jetables connus à l’inscription",
    },
  },
  physicalSafety: {
    label: "SOS discret",
    options: {
      call17: "Afficher le 17",
      call112: "Afficher le 112",
      sms114: "Afficher le SMS au 114",
      silentMode: "Afficher la mention de discrétion",
    },
  },
};

export function sanitizeSecuritySettings(raw) {
  return Object.fromEntries(
    Object.entries(SECURITY_CONTROLS).map(([key, { options }]) => [
      key,
      Object.fromEntries(
        ["enabled", ...Object.keys(options)].map((option) => [
          option,
          raw?.[key]?.[option] !== false,
        ]),
      ),
    ]),
  );
}
