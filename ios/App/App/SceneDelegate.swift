import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        let background = UIColor(red: 14.0 / 255.0, green: 15.0 / 255.0, blue: 18.0 / 255.0, alpha: 1)
        let controller = StrasDriveBridgeViewController()
        window?.backgroundColor = background
        window?.rootViewController = controller
        controller.view.backgroundColor = background
        controller.webView?.isOpaque = false
        controller.webView?.backgroundColor = background
        controller.webView?.scrollView.backgroundColor = background

        window?.makeKeyAndVisible()
        // Chargement : un seul écran jusqu'à ce que le bon écran soit prêt (voir NativeStartup.swift).
        StartupCover.shared.show(in: windowScene)

        // Appli lancée par « Accepter » depuis la Dynamic Island ou l'écran verrouillé.
        connectionOptions.urlContexts.forEach { OfferLink.open($0.url) }
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        // Retour dans l'app : la flèche s'éteint immédiatement
        StrasDriveOnlineArrow.hide()
    }

    func sceneWillResignActive(_ scene: UIScene) {
        // LAISSÉ VIDE EXPRÈS : quand vous glissez vers le haut pour fermer l'app,
        // la flèche ne s'allume pas !
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        // S'allume uniquement si le chauffeur est réellement parti en arrière-plan (écran d'accueil, Waze...)
        StrasDriveOnlineArrow.show()
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        // Si l'app est fermée depuis le multitâche
        StrasDriveOnlineArrow.hide()
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if URLContexts.contains(where: { OfferLink.open($0.url) }) { return }
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
