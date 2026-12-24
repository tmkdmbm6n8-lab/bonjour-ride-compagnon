import type { CapacitorConfig } from '@capacitor/cli';

// L'application tourne avec TanStack Start (SSR, fonctions serveur, dispatch),
// le conteneur mobile charge le site publié avec support complet iOS et Android.
const config: CapacitorConfig = {
  appId: 'fr.strasdrive.ios',
  appName: 'StrasDrive',
  webDir: 'capacitor-shell',
  server: {
    url: 'https://strasdrive.fr',
    cleartext: false,
    androidScheme: 'https',
    errorPath: 'offline.html',
  },
  android: {
    backgroundColor: '#000000',
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#000000',
    scheme: 'StrasDrive',
    // Requis par iOS pour activer le service worker (démarrage en mode avion).
    limitsNavigationsToAppBoundDomains: false,
    allowsLinkPreview: false,
    scrollEnabled: true,
  },
};

export default config;
