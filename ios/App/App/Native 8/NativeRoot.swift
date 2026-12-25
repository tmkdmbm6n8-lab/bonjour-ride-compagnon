import SwiftUI
import UIKit
import Capacitor

// MARK: - Racine SwiftUI

struct NativeRootView: View {
    @StateObject private var session = Session()

    var body: some View {
        Theme.driver = session.phase == .signedIn && session.driverMode && session.canDrive
        Theme.applyAppearance()
        return ZStack {
            Theme.bg.ignoresSafeArea()
            switch session.phase {
            case .loading:
                StartupRoadView(progress: StartupCover.shared.progress)
            case .signedOut:
                AuthRootView()
            case .signedIn:
                VStack(spacing: 0) {
                    OfflineBanner()
                    // Un compte gérant de flotte ouvre son propre espace (couleurs du site), jamais l’administration.
                    if session.user.b("phone_verification_required") {
                        NavigationView { PhoneSetupView() }.navigationViewStyle(StackNavigationViewStyle())
                    } else if session.user.b("fleetManager") && !(session.driverMode && session.canDrive) {
                        FleetSpaceView()
                    } else if session.driverMode && session.canDrive {
                        DriverRootView()
                    } else {
                        RiderRootView()
                    }
                }
                .onAppear { NativePush.start() }
            }
        }
        .environmentObject(session)
        .onChange(of: session.phase) { if $0 == .signedOut { DriverModel.sessionEnded() } }
        .buttonStyle(TapStyle())
        .preferredColorScheme(.dark)
        .accentColor(Theme.accent)
        .onAppear {
            Task {
                StartupCover.shared.advance(to: 0.35)
                await session.bootstrap()
                // Les espaces client et chauffeur terminent le chargement eux-mêmes, une fois la course connue.
                let driving = session.driverMode && session.canDrive
                if session.phase != .signedIn || session.user.b("phone_verification_required") || (session.user.b("fleetManager") && !driving) { StartupCover.shared.finish() }
                else { StartupCover.shared.advance(to: 0.55) }
            }
        }
    }
}

// MARK: - Hébergement dans l'app Capacitor

/// L'interface native est présentée au-dessus du conteneur, qui ne contient que la carte du guidage. Aucune page du site n'est chargée.
enum NativeHost {
    private static var hosting: UIHostingController<NativeRootView>?
    private static var presented = false

    static var disabledForThisLaunch = false

    static func bridgeController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap { $0.windows }.first(where: { $0.isKeyWindow }) ?? scenes.flatMap { $0.windows }.first
        return window?.rootViewController
    }

    static func presentIfNeeded(from root: UIViewController) {
        guard !presented, !disabledForThisLaunch else { return }
        presented = true
        let host = UIHostingController(rootView: NativeRootView())
        host.modalPresentationStyle = .fullScreen
        host.view.backgroundColor = UIColor(Theme.bg)
        hosting = host
        DispatchQueue.main.async { root.present(host, animated: false) }
    }

    /// Retire l'interface native pour laisser voir le guidage derrière (l'état des écrans est conservé).
    static func suspendForGuidance(_ done: @escaping () -> Void) {
        // Demandé au contrôleur qui le présente : une fenêtre ouverte par-dessus part avec lui (sinon elle seule se fermait).
        if let presenter = hosting?.presentingViewController {
            presenter.dismiss(animated: false, completion: done)
        } else { done() }
    }

    static func findBridge() -> CAPBridgeViewController? {
        var vc = bridgeController()
        while let current = vc {
            if let b = current as? CAPBridgeViewController { return b }
            vc = current.presentedViewController
        }
        return nil
    }

    static func backToNative() {
        NativeAPI.shared.paused = false
        guard let host = hosting, let root = findBridge() else { return }
        if host.presentingViewController != nil { return }
        if let other = root.presentedViewController {
            // Une fenêtre (confirmation de fin de course, PIN, chat…) est restée ouverte au-dessus du guidage :
            // on la ferme d'abord, sinon l'écran natif (et les nouvelles courses) ne revient jamais.
            other.dismiss(animated: false) {
                if host.presentingViewController == nil && root.presentedViewController == nil {
                    root.present(host, animated: false)
                }
            }
            return
        }
        root.present(host, animated: false)
    }
}
