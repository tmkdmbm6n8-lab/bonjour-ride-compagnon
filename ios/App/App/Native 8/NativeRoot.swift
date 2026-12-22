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
                    if session.user.b("fleetManager") && !(session.driverMode && session.canDrive) {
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
        .preferredColorScheme(.dark)
        .accentColor(Theme.gold)
        .onAppear {
            Task {
                StartupCover.shared.advance(to: 0.35)
                await session.bootstrap()
                // Les espaces client et chauffeur terminent le chargement eux-mêmes, une fois la course connue.
                let driving = session.driverMode && session.canDrive
                if session.phase != .signedIn || (session.user.b("fleetManager") && !driving) { StartupCover.shared.finish() }
                else { StartupCover.shared.advance(to: 0.55) }
            }
        }
    }
}

// MARK: - Hébergement dans l'app Capacitor

/// L'interface native est présentée au-dessus du conteneur web. Le web reste disponible
/// pour les écrans qui dépendent de Stripe, de l'administration et des documents.
enum NativeHost {
    private static var hosting: UIHostingController<NativeRootView>?
    private static var backButton: UIButton?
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
        host.view.backgroundColor = UIColor(red: 11 / 255, green: 13 / 255, blue: 18 / 255, alpha: 1)
        hosting = host
        DispatchQueue.main.async { root.present(host, animated: false) }
    }

    /// Retire l'interface native pour laisser voir le guidage derrière (l'état des écrans est conservé).
    static func suspendForGuidance(_ done: @escaping () -> Void) {
        if let host = hosting, host.presentingViewController != nil {
            host.dismiss(animated: false, completion: done)
        } else { done() }
    }

    /// Affiche une page du site à la place de l'interface native, avec un bouton pour revenir.
    static func openWeb(_ path: String) {
        guard let root = bridgeController() as? CAPBridgeViewController ?? findBridge() else { return }
        NativeAPI.shared.paused = true
        let show = {
            let urlString = "https://strasdrive.fr" + path
            if let url = URL(string: urlString) { root.webView?.load(URLRequest(url: url)) }
            addBackButton(on: root.view)
        }
        if let host = hosting, host.presentingViewController != nil {
            host.dismiss(animated: false, completion: show)
        } else {
            show()
        }
    }

    static func findBridge() -> CAPBridgeViewController? {
        var vc = bridgeController()
        while let current = vc {
            if let b = current as? CAPBridgeViewController { return b }
            vc = current.presentedViewController
        }
        return nil
    }

    private static func addBackButton(on view: UIView) {
        backButton?.removeFromSuperview()
        let button = UIButton(type: .system)
        button.setTitle("‹  Retour à l’app", for: .normal)
        button.titleLabel?.font = .systemFont(ofSize: 15, weight: .semibold)
        button.setTitleColor(.black, for: .normal)
        button.backgroundColor = UIColor(red: 0.96, green: 0.72, blue: 0, alpha: 1)
        button.layer.cornerRadius = 18
        button.contentEdgeInsets = UIEdgeInsets(top: 9, left: 16, bottom: 9, right: 16)
        button.translatesAutoresizingMaskIntoConstraints = false
        button.addTarget(NativeHostTarget.shared, action: #selector(NativeHostTarget.back), for: .touchUpInside)
        view.addSubview(button)
        NSLayoutConstraint.activate([
            button.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
            button.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
        ])
        backButton = button
    }

    static func backToNative() {
        backButton?.removeFromSuperview()
        backButton = nil
        NativeAPI.shared.adoptSharedSession()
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

final class NativeHostTarget: NSObject {
    static let shared = NativeHostTarget()
    @objc func back() { NativeHost.backToNative() }
}

/// Utilisé par les écrans natifs pour ouvrir une page du site (paiement, documents, administration).
enum WebFallback {
    static func open(_ path: String) { NativeHost.openWeb(path) }
}
