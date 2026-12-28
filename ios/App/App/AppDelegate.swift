

import UIKit
import Capacitor
import ActivityKit
import CoreLocation
import MapboxNavigationCore
import MapboxNavigationUIKit
import MapboxMaps
import UserNotifications
import AudioToolbox
import AVFoundation
import StoreKit
#if canImport(LiveActivityPlugin)
import LiveActivityPlugin
#endif

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        #if canImport(LiveActivityPlugin)
        if #available(iOS 16.2, *) {
            StrasDriveOfferManager.shared.start()
        }
        #endif
        // Bouton « Accepter » des notifications d'offre : actif même quand l'appli est lancée par ce bouton.
        OfferActionHandler.install()
        // Course affichée dans la Dynamic Island et sur l'écran verrouillé.
        if #available(iOS 16.2, *) { OfferIsland.shared.start() }
        // Appels vocaux : l'app doit pouvoir sonner dès qu'une notification d'appel la réveille.
        CallCenter.shared.install()
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {}

    func applicationDidEnterBackground(_ application: UIApplication) {}

    func applicationWillEnterForeground(_ application: UIApplication) {}

    func applicationDidBecomeActive(_ application: UIApplication) {}

    func applicationWillTerminate(_ application: UIApplication) {
        StrasDriveOnlineArrow.endAllBlocking()
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
        // Jeton pour l'interface native (même valeur que celle du plugin web).
        NotificationCenter.default.post(name: Notification.Name("StrasDriveAPNsToken"), object: deviceToken.map { String(format: "%02x", $0) }.joined())
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
}

// Controller unique pour enregistrer les plugins Capacitor
class StrasDriveBridgeViewController: CAPBridgeViewController {
    static func configureAudioSession() {
        AppAudio.playback(activate: true)
    }

    /// L'app est entièrement native : le conteneur ouvre une page vide et transparente rangée dans l'app, jamais le site.
    /// Il reste seulement comme support de la carte du guidage.
    override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        descriptor.serverURL = nil
        descriptor.errorPath = nil
        descriptor.limitsNavigationsToAppBoundDomains = false
        return descriptor
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // Interface native : seul contenu visible de l'app.
        NativeHost.presentIfNeeded(from: self)
    }

    override func capacitorDidLoad() {
        // Les sons de l'app (nouvelle course, message…) doivent sonner même avec le mode silencieux,
        // sans couper la musique ni la voix du guidage.
        Self.configureAudioSession()
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            Self.configureAudioSession()
        }
        bridge?.registerPluginInstance(StrasDriveSecurityPlugin())
        bridge?.registerPluginInstance(StrasDriveNavigationPlugin())
        bridge?.registerPluginInstance(StrasDriveTrackingPlugin())
        bridge?.registerPluginInstance(StrasDriveDevicePlugin())
        bridge?.registerPluginInstance(StrasDriveSecureStorePlugin())
        #if canImport(LiveActivityPlugin)
        bridge?.registerPluginInstance(StrasDriveOffersPlugin())
        #endif
    }
}

/// Coffre-fort de l'iPhone (Keychain) : copie de secours de la session pour ne pas être déconnecté.
@objc(StrasDriveSecureStorePlugin)
public class StrasDriveSecureStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StrasDriveSecureStorePlugin"
    public let jsName = "StrasDriveSecureStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)
    ]

    private let service = "fr.strasdrive.secure"

    private func query(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: key]
    }

    @objc func get(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else { call.reject("Clé manquante"); return }
        var q = query(key)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess,
           let data = out as? Data, let value = String(data: data, encoding: .utf8) {
            call.resolve(["value": value])
        } else {
            call.resolve([:])
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty, let value = call.getString("value"),
              let data = value.data(using: .utf8) else { call.reject("Valeur manquante"); return }
        SecItemDelete(query(key) as CFDictionary)
        var q = query(key)
        q[kSecValueData as String] = data
        // Accessible après le premier déverrouillage : la session reste lisible quand l'écran est verrouillé.
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(q as CFDictionary, nil)
        if status == errSecSuccess { call.resolve() } else { call.reject("Keychain indisponible (\(status))") }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else { call.reject("Clé manquante"); return }
        SecItemDelete(query(key) as CFDictionary)
        call.resolve()
    }
}

/// Vibration réelle de l'iPhone et écran qui reste allumé.
@objc(StrasDriveDevicePlugin)
public class StrasDriveDevicePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StrasDriveDevicePlugin"
    public let jsName = "StrasDriveDevice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "vibrate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scheduleReminders", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise)
    ]

    /// Remplace tous les rappels de réservation (identifiants « resa-… ») par la liste reçue.
    @objc func scheduleReminders(_ call: CAPPluginCall) {
        let items = (call.getArray("items") as? [[String: Any]]) ?? []
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            guard granted else { call.resolve(); return }
            center.getPendingNotificationRequests { pending in
                let old = pending.map { $0.identifier }.filter { $0.hasPrefix("resa-") }
                center.removePendingNotificationRequests(withIdentifiers: old)
                for item in items {
                    guard let id = item["id"] as? String, id.hasPrefix("resa-"),
                          let at = (item["at"] as? NSNumber)?.doubleValue else { continue }
                    let delay = at / 1000 - Date().timeIntervalSince1970
                    if delay < 5 { continue }
                    let content = UNMutableNotificationContent()
                    content.title = (item["title"] as? String) ?? "StrasDrive"
                    content.body = (item["body"] as? String) ?? ""
                    content.sound = .default
                    let trigger = UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)
                    center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
                }
                call.resolve()
            }
        }
    }

    /// Demande l'avis App Store (iOS limite lui-même la fréquence d'affichage).
    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
                .first(where: { $0.activationState == .foregroundActive }) {
                SKStoreReviewController.requestReview(in: scene)
            }
            call.resolve()
        }
    }

    @objc func setBadge(_ call: CAPPluginCall) {
        let count = max(0, call.getInt("count") ?? 0)
        DispatchQueue.main.async {
            if #available(iOS 16.0, *) {
                UNUserNotificationCenter.current().setBadgeCount(count) { _ in }
            } else {
                UIApplication.shared.applicationIconBadgeNumber = count
            }
            call.resolve()
        }
    }

    /// Motif [vibration, pause, vibration, …] en millisecondes : une vibration longue fait vibrer l'iPhone, une courte donne un tap.
    @objc func vibrate(_ call: CAPPluginCall) {
        let raw = call.getArray("pattern") ?? []
        let pattern = raw.compactMap { ($0 as? NSNumber)?.doubleValue }.prefix(12)
        DispatchQueue.main.async {
            let tap = UIImpactFeedbackGenerator(style: .heavy)
            tap.prepare()
            var offset = 0.0
            for (index, ms) in pattern.enumerated() {
                if index % 2 == 0, ms > 0 {
                    let at = offset
                    DispatchQueue.main.asyncAfter(deadline: .now() + at / 1000) {
                        if ms >= 250 { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) } else { tap.impactOccurred() }
                    }
                }
                offset += max(0, ms)
            }
            call.resolve()
        }
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }
}

/// Position du chauffeur en ligne, même quand l'app est en arrière-plan (la page web envoie ensuite la position au serveur).
@objc(StrasDriveTrackingPlugin)
public class StrasDriveTrackingPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "StrasDriveTrackingPlugin"
    public let jsName = "StrasDriveTracking"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private var manager: CLLocationManager?

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // Le mode « Location updates » doit être activé dans Xcode, sinon iOS ferait planter l'app : on vérifie avant.
            let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
            let background = modes.contains("location")
            if self.manager == nil {
                let m = CLLocationManager()
                m.delegate = self
                m.desiredAccuracy = kCLLocationAccuracyBest
                m.distanceFilter = 5
                m.activityType = .automotiveNavigation
                m.pausesLocationUpdatesAutomatically = false
                if background {
                    m.allowsBackgroundLocationUpdates = true
                    m.showsBackgroundLocationIndicator = true
                }
                self.manager = m
                let status = m.authorizationStatus
                if status == .notDetermined || status == .authorizedWhenInUse { m.requestAlwaysAuthorization() }
                m.startUpdatingLocation()
            }
            call.resolve(["background": background])
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.manager?.stopUpdatingLocation()
            self.manager?.delegate = nil
            self.manager = nil
            call.resolve()
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let l = locations.last, l.horizontalAccuracy >= 0, l.horizontalAccuracy < 200 else { return }
        notifyListeners("location", data: [
            "lat": l.coordinate.latitude,
            "lng": l.coordinate.longitude,
            "heading": l.course >= 0 ? l.course : NSNull(),
            "speed": l.speed >= 0 ? l.speed : NSNull(),
            "accuracy": l.horizontalAccuracy,
            "timestamp": l.timestamp.timeIntervalSince1970 * 1000
        ])
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
}

#if canImport(LiveActivityPlugin)
@objc(StrasDriveOffersPlugin)
public class StrasDriveOffersPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StrasDriveOffersPlugin"
    public let jsName = "StrasDriveOffers"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endOffers", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reconcile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setOnline", returnType: CAPPluginReturnPromise)
    ]

    @objc func setOnline(_ call: CAPPluginCall) {
        let online = call.getBool("online") ?? false
        Task { @MainActor in
            StrasDriveOnlineArrow.setOnline(online)
            call.resolve()
        }
    }

    @objc func configure(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw),
              url.scheme == "https", url.host == "strasdrive.fr",
              url.path == "/api/public/native/live-activity-token",
              let device = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "device" })?.value,
              device.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
            call.reject("Invalid callback URL"); return
        }
        Task { @MainActor in
            if #available(iOS 16.2, *) { StrasDriveOfferManager.shared.configure(url) }
            call.resolve()
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        Task { @MainActor in
            if #available(iOS 16.2, *) {
                StrasDriveOfferManager.shared.clear()
                await StrasDriveOfferManager.shared.endOffers(id: nil)
            }
            call.resolve()
        }
    }

    @objc func endOffers(_ call: CAPPluginCall) {
        let id = call.getString("id")
        Task { @MainActor in
            if #available(iOS 16.2, *) { await StrasDriveOfferManager.shared.endOffers(id: id) }
            call.resolve()
        }
    }

    @objc func reconcile(_ call: CAPPluginCall) {
        Task { @MainActor in
            if #available(iOS 16.2, *) { await StrasDriveOfferManager.shared.reconcile() }
            call.resolve()
        }
    }
}

@available(iOS 16.2, *)
@MainActor
private final class StrasDriveOfferManager {
    static let shared = StrasDriveOfferManager()
    private let endpointKey = "sd.native.offer-token-endpoint"
    private var endpoint: URL?
    private var discovery: Task<Void, Never>?
    private var observers: [String: Task<Void, Never>] = [:]
    private var generation = UUID()

    func start() {
        if endpoint == nil, let raw = UserDefaults.standard.string(forKey: endpointKey) {
            endpoint = URL(string: raw)
        }
        guard discovery == nil else { return }
        scan()
        discovery = Task { [weak self] in
            for await activity in Activity<GenericAttributes>.activityUpdates {
                self?.observe(activity)
            }
        }
    }

    func configure(_ url: URL) {
        if endpoint != url { generation = UUID() }
        endpoint = url
        UserDefaults.standard.set(url.absoluteString, forKey: endpointKey)
        start()
        scan()
    }

    func clear() {
        generation = UUID()
        endpoint = nil
        UserDefaults.standard.removeObject(forKey: endpointKey)
    }

    private func scan() {
        for activity in Activity<GenericAttributes>.activities {
            observe(activity)
            if let token = activity.pushToken {
                Task { await self.send(token, for: activity) }
            }
        }
    }

    private func observe(_ activity: Activity<GenericAttributes>) {
        guard observers[activity.id] == nil else { return }
        observers[activity.id] = Task { [weak self] in
            for await token in activity.pushTokenUpdates {
                await self?.send(token, for: activity)
            }
            self?.observers.removeValue(forKey: activity.id)
        }
    }

    private func send(_ token: Data, for activity: Activity<GenericAttributes>) async {
        guard let url = endpoint else { return }
        let currentGeneration = generation
        let payload = ["id": activity.attributes.id, "activityId": activity.id,
                       "token": token.map { String(format: "%02x", $0) }.joined()]
        for attempt in 0..<3 {
            guard endpoint == url, generation == currentGeneration else { return }
            do {
                var request = URLRequest(url: url)
                request.httpMethod = "POST"
                request.timeoutInterval = 15
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                request.httpBody = try JSONSerialization.data(withJSONObject: payload)
                let (data, response) = try await URLSession.shared.data(for: request, delegate: nil)
                guard endpoint == url, generation == currentGeneration else { return }
                if let http = response as? HTTPURLResponse {
                    if (200...299).contains(http.statusCode) {
                        let result = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
                        if result?["closing"] as? Bool == true {
                            await activity.end(nil, dismissalPolicy: .immediate)
                        }
                        return
                    }
                    if (400..<500).contains(http.statusCode), http.statusCode != 429 { return }
                }
            } catch {}
            if attempt < 2 { try? await Task.sleep(nanoseconds: UInt64(attempt + 1) * 2_000_000_000) }
        }
    }

    func endOffers(id: String?) async {
        for activity in Activity<GenericAttributes>.activities {
            if let id, activity.attributes.id != id { continue }
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }

    func reconcile() async {
        for activity in Activity<GenericAttributes>.activities {
            let values = activity.content.state.values
            let deadline = Double(values["expiresAt"] ?? "") ?? 0
            if values["type"] == "rider_ride" { continue }
            if values["type"] != "driver_offer" || deadline <= Date().timeIntervalSince1970 {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
        scan()
    }
}
#endif

// MARK: - Flèche dorée « En ligne » (Dynamic Island épurée)
@MainActor
enum StrasDriveOnlineArrow {
    private static let key = "sd.native.driver-online"
    static var isOnline: Bool { UserDefaults.standard.bool(forKey: key) }

    static func setOnline(_ online: Bool) {
        UserDefaults.standard.set(online, forKey: key)
        if !online { hide() }
    }

    static func show() {
        guard isOnline else { return }
        if #available(iOS 16.2, *) {
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
            let running = Activity<GenericAttributes>.activities.contains {
                $0.attributes.id == "driver-online" || $0.attributes.staticValues["type"] == "driver_online"
            }
            if running { return }
            let attributes = GenericAttributes(id: "driver-online", staticValues: ["type": "driver_online"])
            let state = GenericAttributes.ContentState(values: ["type": "driver_online"])
            _ = try? Activity.request(attributes: attributes, content: .init(state: state, staleDate: nil), pushType: nil)
        }
    }

    static func hide() {
        if #available(iOS 16.2, *) {
            for activity in Activity<GenericAttributes>.activities {
                if activity.attributes.id == "driver-online" || activity.attributes.staticValues["type"] == "driver_online" {
                    Task { await activity.end(nil, dismissalPolicy: .immediate) }
                }
            }
        }
    }

    nonisolated static func endAllBlocking() {
        guard #available(iOS 16.2, *) else { return }
        let done = DispatchSemaphore(value: 0)
        Task.detached {
            for activity in Activity<GenericAttributes>.activities {
                if activity.attributes.id == "driver-online" || activity.attributes.staticValues["type"] == "driver_online" {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
            done.signal()
        }
        _ = done.wait(timeout: .now() + 2)
    }
}

/// Carte sombre aux couleurs du site pour le guidage.
final class StrasDriveStyle: StandardNightStyle {
    required init() {
        super.init()
        mapStyleURL = URL(string: "mapbox://styles/mapbox/dark-v11")!
        previewMapStyleURL = mapStyleURL
        styleType = .night
    }
}

/// Zone de la page web où les touchers sont renvoyés à la carte native (derrière la page).
enum NavPassThrough {
    static var rect: CGRect = .zero
    static var holes: [CGRect] = []
    static var enabled = false
    static weak var navView: UIView?
    static weak var soundView: UIView?
    static var soundFrame: CGRect = .zero
    static var installed = false
    /// Écran de guidage natif (bandeau + volet) posé au-dessus de la carte : ses boutons passent avant la carte.
    static weak var overlay: UIView?

    /// Fait en sorte que la WKWebView laisse la carte native recevoir les touchers (déplacer, zoomer, pivoter)
    /// dans la zone de carte, tout en gardant la fiche, le volet et les boutons web actifs ailleurs.
    static func install(on webView: UIView) {
        guard !installed else { return }
        installed = true
        let cls: AnyClass = type(of: webView)
        let selector = #selector(UIView.hitTest(_:with:))
        guard let method = class_getInstanceMethod(cls, selector) else { return }
        typealias HitTestFn = @convention(c) (AnyObject, Selector, CGPoint, UIEvent?) -> UIView?
        let original = unsafeBitCast(method_getImplementation(method), to: HitTestFn.self)
        let block: @convention(block) (UIView, CGPoint, UIEvent?) -> UIView? = { view, point, event in
            if let o = overlay, o.window != nil, o.isDescendant(of: view),
               let hit = o.hitTest(view.convert(point, to: o), with: event) { return hit }
            if enabled, let sound = soundView, sound.alpha > 0, soundFrame.contains(point) { return sound }
            if enabled, let nav = navView, rect.contains(point), !holes.contains(where: { $0.contains(point) }) {
                let converted = view.convert(point, to: nav)
                if let target = nav.hitTest(converted, with: event) { return target }
            }
            return original(view, selector, point, event)
        }
        class_replaceMethod(cls, selector, imp_implementationWithBlock(block), method_getTypeEncoding(method))
    }
}

/// Fournisseur de navigation Mapbox unique, réutilisé à chaque guidage.
@MainActor var sharedNavProvider: MapboxNavigationProvider?

@objc(StrasDriveNavigationPlugin)
public class StrasDriveNavigationPlugin: CAPPlugin, CAPBridgedPlugin, NavigationViewControllerDelegate, UIGestureRecognizerDelegate {
    public let identifier = "StrasDriveNavigationPlugin"
    public let jsName = "StrasDriveNavigation"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "layout", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recenter", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRadars", returnType: CAPPluginReturnPromise)
    ]

    @MainActor private var provider: MapboxNavigationProvider?
    @MainActor private weak var navigationController: NavigationViewController?
    @MainActor private var generation = UUID()
    @MainActor private var pending = false
    @MainActor private var embedded = false
    @MainActor private var activeKey: String?
    @MainActor private var suspended = false

    /// Accès Swift (écran de guidage natif) et écoute des événements normalement envoyés à la page web.
    public static weak var shared: StrasDriveNavigationPlugin?
    /// Vrai quand l'écran de guidage natif pilote le plugin : les appels venant de la page web sont ignorés.
    public static var nativeControlled = false
    public static var eventSink: ((String, [String: Any]) -> Void)?
    private func emit(_ name: String, data: [String: Any]) {
        notifyListeners(name, data: data)
        StrasDriveNavigationPlugin.eventSink?(name, data)
    }

    public override func load() {
        StrasDriveNavigationPlugin.shared = self
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.muteForBackground() }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in if !callInProgress { self?.unmuteFromBackground() } }
        }
        // Pendant un appel, la voix du guidage se tait : elle couperait le micro.
        NotificationCenter.default.addObserver(forName: Notification.Name("StrasDriveCallChanged"), object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                if callInProgress { self?.muteForBackground() }
                else if UIApplication.shared.applicationState != .background { self?.unmuteFromBackground() }
            }
        }
    }

    @MainActor private var mutedBeforeBackground: Bool?

    /// Itinéraire calculé pendant que le serveur vérifie la course : la navigation s'ouvre dès la réponse.
    @MainActor private var prepared: (lat: Double, lng: Double, at: Date, task: Task<NavigationRoutes, any Error>)?

    @MainActor func prepareRoute(from: CLLocationCoordinate2D, to: CLLocationCoordinate2D) {
        guard navigationController == nil, !pending, CLLocationCoordinate2DIsValid(from), CLLocationCoordinate2DIsValid(to) else { return }
        prepared = (to.latitude, to.longitude, Date(), routes(from: from, to: to))
    }

    @MainActor private func navProvider() -> MapboxNavigationProvider {
        // Un seul MapboxNavigationProvider pour toute la vie de l'app : le SDK plante (checkInstanceIsUnique)
        // si on en crée un deuxième pendant que l'ancien existe encore (ex. passage au guidage vers la destination après le PIN).
        if LocalizationManager.customLocalizationBundle == nil { LocalizationManager.customLocalizationBundle = Self.frenchTexts() }
        let provider = sharedNavProvider ?? MapboxNavigationProvider(coreConfig: .init(locationSource: .live, locale: Locale(identifier: "fr_FR"), ttsConfig: .localOnly))
        sharedNavProvider = provider
        return provider
    }

    /// Bulle du deuxième itinéraire en français (l'app n'a pas de version par langue : le module affichait « Similar ETA »).
    private static func frenchTexts() -> Bundle? {
        guard let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("sd-navigation-fr.bundle", isDirectory: true) else { return nil }
        let texts = """
        "ROUTE_CALLOUT_SIMILAR_ETA" = "Temps similaire";
        "ROUTE_CALLOUT_FASTER" = "plus rapide";
        "ROUTE_CALLOUT_SLOWER" = "plus long";
        """
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try texts.write(to: folder.appendingPathComponent("Localizable.strings"), atomically: true, encoding: .utf8)
        } catch { return nil }
        return Bundle(url: folder)
    }

    @MainActor private func routes(from: CLLocationCoordinate2D, to: CLLocationCoordinate2D) -> Task<NavigationRoutes, any Error> {
        let options = NavigationRouteOptions(coordinates: [from, to])
        options.locale = Locale(identifier: "fr_FR")
        return navProvider().mapboxNavigation.routingProvider().calculateRoutes(options: options)
    }

    /// App en arrière-plan : le guidage continue (GPS actif) mais la voix est coupée.
    @MainActor private func muteForBackground() {
        guard mutedBeforeBackground == nil, let synth = provider?.routeVoiceController.speechSynthesizer else { return }
        mutedBeforeBackground = synth.muted
        synth.muted = true
    }

    /// Retour dans l'app : la voix retrouve son état d'avant (actif ou coupé par le chauffeur).
    @MainActor private func unmuteFromBackground() {
        guard let synth = provider?.routeVoiceController.speechSynthesizer, let before = mutedBeforeBackground else { return }
        synth.muted = before
        mutedBeforeBackground = nil
    }

    /// (Ancien comportement, plus utilisé) App en arrière-plan : plus de guidage, plus de voix.
    @MainActor private func suspendForBackground() {
        guard navigationController != nil || pending else { return }
        generation = UUID()
        pending = false
        if embedded {
            tearDownEmbedded()
        } else {
            navigationController?.dismiss(animated: false)
        }
        navigationController = nil
        provider = nil
        activeKey = nil
        suspended = true
        emit("suspended", data: [:])
    }

    /// Retour dans l'app : la page relance le guidage.
    @MainActor private func resumeFromBackground() {
        guard suspended else { return }
        suspended = false
        emit("resume", data: [:])
    }

    @objc func hide(_ call: CAPPluginCall) {
        if StrasDriveNavigationPlugin.nativeControlled { call.resolve(); return }
        Task { @MainActor in
            self.navigationController?.view.isHidden = true
            NavPassThrough.enabled = false
            call.resolve()
        }
    }

    @MainActor private var insetTop: CGFloat = 0
    @MainActor private var insetBottom: CGFloat = 0
    @MainActor private var savedWebState: (opaque: Bool, color: UIColor?, scroll: UIColor?, host: UIColor?)?

    @MainActor private var tapForwarder: UITapGestureRecognizer?

    public func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                                  shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    /// Le guidage est derrière la page web : un toucher sur une zone vide de la page (hors boutons web)
    /// est transmis au bouton natif situé à cet endroit (son, vue d'ensemble, signalement…).
    @MainActor @objc private func forwardTap(_ gesture: UITapGestureRecognizer) {
        guard embedded, let web = bridge?.webView, let controller = navigationController else { return }
        let p = gesture.location(in: web)
        let js = "(function(){var e=document.elementFromPoint(\(p.x),\(p.y));return !!(e&&(e===document.documentElement||e===document.body||(e.classList&&e.classList.contains('drv-active-ride-page'))));})()"
        web.evaluateJavaScript(js) { result, _ in
            guard (result as? Bool) == true else { return }
            Task { @MainActor in
                let point = web.convert(p, to: controller.view)
                var view = controller.view.hitTest(point, with: nil)
                while let v = view {
                    if let control = v as? UIControl { control.sendActions(for: .touchUpInside); return }
                    if v === controller.view { return }
                    view = v.superview
                }
            }
        }
    }

    /// Ne garde que le bouton du son : retire « vue d'ensemble » et « signalement » du guidage natif.
    @MainActor private weak var soundButton: UIView?
    @MainActor private var slotRect: CGRect = .zero
    @MainActor private var sentSlot: CGRect = .zero

    @MainActor private func trimFloatingButtons() {
        guard embedded, let root = navigationController?.view else { return }
        var found: [UIView] = []
        func walk(_ view: UIView) {
            for sub in view.subviews {
                let name = NSStringFromClass(type(of: sub))
                let frame = sub.convert(sub.bounds, to: root)
                let looksFloating = sub is UIButton && abs(frame.width - frame.height) < 2
                    && frame.width >= 36 && frame.width <= 72 && frame.maxX > root.bounds.width * 0.8 && frame.minY > 120
                if name.contains("FloatingButton") || looksFloating { found.append(sub) }
                walk(sub)
            }
        }
        walk(root)
        func frameOf(_ v: UIView) -> CGRect { v.convert(v.bounds, to: root) }
        found.sort { frameOf($0).minY < frameOf($1).minY }
        if soundButton == nil {
            guard found.count >= 3 else { return }
            let keywords = ["mute", "volume", "voice", "sound", "son", "vocal", "audio"]
            soundButton = found.first { v in
                let label = ((v.accessibilityLabel ?? "") + " " + (v.accessibilityIdentifier ?? "")).lowercased()
                return keywords.contains { label.contains($0) }
            } ?? found[1]
        }
        guard let keep = soundButton else { return }
        // Les autres boutons restent « en place » mais invisibles et intouchables : la mise en page ne bouge pas
        // et le SDK ne peut pas les réafficher.
        for button in found where button !== keep {
            button.alpha = 0
            button.isUserInteractionEnabled = false
        }
        // Le bouton du SDK reste caché à sa place d'origine ; on pose le nôtre, qui lui transmet le toucher.
        keep.alpha = 0
        keep.isUserInteractionEnabled = false
        let base = keep.superview.map { $0.convert(keep.frame, to: root) } ?? frameOf(keep)
        let size = max(base.width, 44)
        let bottomY = (focusLine > 0 ? focusLine - 6 - size : base.maxY + 10)
        let upperY = bottomY - 10 - size
        slotRect = CGRect(x: 12, y: bottomY, width: size, height: size)
        let mine: UIButton
        if let existing = mySound { mine = existing } else {
            mine = UIButton(type: .custom)
            mine.backgroundColor = UIColor(red: 14 / 255, green: 17 / 255, blue: 23 / 255, alpha: 1)
            mine.layer.borderWidth = 1.5
            mine.layer.borderColor = UIColor(red: 46 / 255, green: 52 / 255, blue: 66 / 255, alpha: 1).cgColor
            mine.tintColor = .white
            mine.addTarget(self, action: #selector(soundTapped), for: .touchUpInside)
            root.addSubview(mine)
            mySound = mine
        }
        mine.frame = CGRect(x: 12, y: upperY, width: size, height: size)
        mine.layer.cornerRadius = size / 2
        root.bringSubviewToFront(mine)
        syncSoundIcon()
        if let web = bridge?.webView {
            NavPassThrough.soundView = mine
            // Guidage natif : le bouton visible est en haut à droite, l'ancienne place reste de la carte.
            NavPassThrough.soundFrame = StrasDriveNavigationPlugin.nativeControlled ? .zero : mine.convert(mine.bounds, to: web).insetBy(dx: -4, dy: -4)
        }
    }

    @MainActor private var mySound: UIButton?

    /// Le toucher sur notre bouton est transmis au bouton du son du SDK.
    @MainActor @objc private func soundTapped() {
        if let control = soundButton as? UIControl { control.sendActions(for: .touchUpInside) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in
            Task { @MainActor in self?.syncSoundIcon() }
        }
    }

    /// Recopie le pictogramme du bouton du SDK (haut-parleur actif ou barré).
    @MainActor private func syncSoundIcon() {
        guard let mine = mySound else { return }
        if let image = (soundButton as? UIButton)?.currentImage {
            mine.setImage(image.withRenderingMode(.alwaysTemplate), for: .normal)
        } else if mine.currentImage == nil {
            mine.setImage(UIImage(systemName: "speaker.wave.2.fill"), for: .normal)
        }
    }

    @MainActor private func slotPayload() -> [String: Any] {
        ["x": slotRect.minX, "y": slotRect.minY, "w": slotRect.width, "h": slotRect.height]
    }

    /// Longueur du trajet et avancement affiché : la ligne raccourcit en continu entre deux positions GPS.
    @MainActor private var routeMeters = 1.0
    @MainActor private var shownFraction = 0.0
    @MainActor private var lastPaint = 0.0

    /// Itinéraire (couleurs de la ligne GPS) : on force la couleur des couches de trait de l'itinéraire.
    @MainActor private func paintRoute() {
        guard embedded, let map = navigationController?.navigationMapView?.mapView.mapboxMap else { return }
        for info in map.allLayerIdentifiers {
            let id = info.id.lowercased()
            // Pas de flèche de virage dessinée sur le trajet : la seule flèche de la carte est celle de la voiture.
            if id.hasPrefix("com.mapbox.navigation.arrow") {
                try? map.setLayerProperty(for: info.id, property: "visibility", value: "none")
                continue
            }
            guard info.type == .line else { continue }
            // Deuxième itinéraire : une ligne grise discrète, sans bord, pour ne pas la confondre avec le trajet.
            if id.contains("route_line.alternative") {
                try? map.setLayerProperty(for: info.id, property: "line-opacity", value: id.hasSuffix(".casing") ? 0.0 : 0.35)
                continue
            }
            guard id.contains("route"), !id.contains("case"), !id.contains("casing"),
                  !id.contains("alt"), !id.contains("restricted") else { continue }
            // Blanche partout ; la partie déjà parcourue devient transparente.
            let traveled = max(0, min(0.99, shownFraction))
            var gradient: [Any] = ["interpolate", ["linear"], ["line-progress"]]
            if traveled > 0.0005 { gradient += [0, "rgba(255,255,255,0)", traveled - 0.0001, "rgba(255,255,255,0)"] as [Any] }
            gradient += [traveled, "#ffffff", 1, "#ffffff"] as [Any]
            try? map.setLayerProperty(for: info.id, property: "line-gradient", value: gradient)
            try? map.setLayerProperty(for: info.id, property: "line-color", value: "#ffffff")
        }
        paintDashes(map)
    }

    // Traits au milieu du tracé, comme la route du logo : 7 m de trait, 8 m de vide, posés sur la route (c'est la voiture qui avance).
    // Pour les enlever : passer `roadDashes` à false.
    private static let roadDashes = true
    private static let dashLength = 7.0, dashPeriod = 15.0
    @MainActor private var dashes: [[[Double]]] = []
    @MainActor private var dashMeters = 0.0
    @MainActor private var dashKey = ""
    @MainActor private var firstDash = -1

    /// Découpe le trajet en traits, une seule fois par itinéraire.
    @MainActor private func loadDashes(_ line: [CLLocationCoordinate2D]) {
        guard Self.roadDashes, let first = line.first, let last = line.last, line.count > 1 else { return }
        let key = "\(line.count)|\(first.latitude)|\(first.longitude)|\(last.latitude)|\(last.longitude)"
        guard key != dashKey else { return }
        dashKey = key
        firstDash = -1
        var found: [[[Double]]] = []
        var current: [[Double]] = []
        var done = 0.0
        for i in 1..<line.count {
            let a = line[i - 1], b = line[i]
            let length = hypot((b.longitude - a.longitude) * 111_320 * cos(a.latitude * Double.pi / 180), (b.latitude - a.latitude) * 110_540)
            guard length > 0 else { continue }
            func at(_ meters: Double) -> [Double] {
                let t = meters / length
                return [a.longitude + (b.longitude - a.longitude) * t, a.latitude + (b.latitude - a.latitude) * t]
            }
            var here = 0.0
            while here < length {
                let inside = (done + here).truncatingRemainder(dividingBy: Self.dashPeriod)
                let drawing = inside < Self.dashLength - 0.001
                let step = max(0.01, min(length - here, (drawing ? Self.dashLength : Self.dashPeriod) - inside))
                if drawing {
                    if current.isEmpty { current.append(at(here)) }
                    current.append(at(here + step))
                } else if !current.isEmpty {
                    found.append(current); current = []
                }
                here += step
            }
            done += length
        }
        if current.count > 1 { found.append(current) }
        dashes = found
        dashMeters = done
    }

    /// Les 1 300 prochains mètres de traits. Redessinés seulement quand la voiture en dépasse un.
    @MainActor private func paintDashes(_ map: MapboxMap) {
        let source = "sd-road-dashes", main = "com.mapbox.navigation.route_line.main"
        guard Self.roadDashes, !dashes.isEmpty, map.layerExists(withId: main) else { return }
        let next = max(0, Int(((shownFraction * dashMeters - 2) / Self.dashPeriod).rounded(.up)))
        let known = map.sourceExists(withId: source)
        if !known || next != firstDash {
            let ahead = Array(dashes.dropFirst(next).prefix(87))
            let data: [String: Any] = ["type": "Feature", "properties": [String: Any](), "geometry": ["type": "MultiLineString", "coordinates": ahead] as [String: Any]]
            if known { try? map.setSourceProperty(for: source, property: "data", value: data) }
            else { try? map.addSource(withId: source, properties: ["type": "geojson", "tolerance": 0.1, "data": data] as [String: Any]) }
            firstDash = next
        }
        guard !map.layerExists(withId: source) else { return }
        let layer: [String: Any] = [
            "id": source, "type": "line", "source": source,
            "paint": [
                "line-color": "#44403c",
                "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.4, 16, 1.9, 17, 2.5, 19, 3.8] as [Any],
                "line-opacity": ["interpolate", ["linear"], ["zoom"], 14.4, 0, 15.2, 1] as [Any]
            ] as [String: Any]
        ]
        try? map.addLayer(with: layer, layerPosition: .above(main))
    }

    @MainActor private var styledMap = false
    @MainActor private var lastBannerKey = ""

    /// Envoie à la page les informations du bandeau du guidage : rue, distance et pictogramme de la manœuvre.
    @MainActor private func publishBanner() {
        guard embedded, let root = navigationController?.view else { return }
        var labels: [(text: String, size: CGFloat)] = []
        var maneuver: UIView?
        func walk(_ v: UIView) {
            let f = v.convert(v.bounds, to: root)
            if f.minY < 260 {
                if let l = v as? UILabel, let t = l.text?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty {
                    labels.append((t, l.font.pointSize))
                }
                if NSStringFromClass(type(of: v)).contains("ManeuverView"), f.width > 20,
                   f.width * f.height > (maneuver.map { $0.bounds.width * $0.bounds.height } ?? 0) { maneuver = v }
            }
            for sub in v.subviews { walk(sub) }
        }
        walk(root)
        let pattern = try? NSRegularExpression(pattern: "^\\d+([.,]\\d+)?\\s?(m|km|ft|mi)$", options: [.caseInsensitive])
        func isDistance(_ t: String) -> Bool {
            pattern?.firstMatch(in: t, range: NSRange(t.startIndex..., in: t)) != nil
        }
        let distance = labels.first { isDistance($0.text) }?.text ?? ""
        let street = labels.filter { !isDistance($0.text) }.max { $0.size < $1.size }?.text ?? ""
        var arrow = ""
        if let m = maneuver, m.bounds.width > 0, m.bounds.height > 0 {
            let image = UIGraphicsImageRenderer(bounds: m.bounds).image { ctx in m.layer.render(in: ctx.cgContext) }
            if let data = image.pngData() { arrow = "data:image/png;base64," + data.base64EncodedString() }
        }
        let key = street + "|" + distance + "|" + String(arrow.count)
        guard key != lastBannerKey, !(street.isEmpty && distance.isEmpty) else { return }
        lastBannerKey = key
        emit("banner", data: ["street": street, "distance": distance, "arrow": arrow])
    }

    // Radars de l'itinéraire, posés sur la carte du guidage.
    @MainActor private var radarPoints: [(id: String, lat: Double, lng: Double)] = []
    @MainActor private var radarManager: PointAnnotationManager?

    @objc func setRadars(_ call: CAPPluginCall) {
        var list: [(id: String, lat: Double, lng: Double)] = []
        if let items = call.options["radars"] as? [[String: Any]] {
            for d in items {
                if let id = d["id"] as? String, let lat = (d["lat"] as? NSNumber)?.doubleValue,
                   let lng = (d["lng"] as? NSNumber)?.doubleValue { list.append((id, lat, lng)) }
            }
        }
        Task { @MainActor in
            self.radarPoints = list
            self.renderRadars()
            call.resolve()
        }
    }

    @MainActor private func radarIcon() -> UIImage {
        let size = CGSize(width: 46, height: 46)
        return UIGraphicsImageRenderer(size: size).image { _ in
            let rect = CGRect(origin: .zero, size: size).insetBy(dx: 3, dy: 3)
            let circle = UIBezierPath(ovalIn: rect)
            UIColor(red: 220 / 255, green: 38 / 255, blue: 38 / 255, alpha: 1).setFill(); circle.fill()
            UIColor.white.setStroke(); circle.lineWidth = 3; circle.stroke()
            UIColor.white.setFill()
            UIBezierPath(roundedRect: CGRect(x: 12, y: 13, width: 22, height: 14), cornerRadius: 3).fill()
            UIBezierPath(rect: CGRect(x: 21, y: 27, width: 4, height: 7)).fill()
            UIColor(red: 220 / 255, green: 38 / 255, blue: 38 / 255, alpha: 1).setFill()
            UIBezierPath(ovalIn: CGRect(x: 19, y: 16, width: 8, height: 8)).fill()
        }
    }

    @MainActor private func renderRadars() {
        guard embedded, let mapView = navigationController?.navigationMapView?.mapView else { return }
        if radarManager == nil { radarManager = mapView.annotations.makePointAnnotationManager() }
        let icon = radarIcon()
        radarManager?.annotations = radarPoints.map { point in
            var a = PointAnnotation(id: "radar-" + point.id, coordinate: CLLocationCoordinate2D(latitude: point.lat, longitude: point.lng))
            a.image = .init(image: icon, name: "sd-radar")
            return a
        }
    }

    /// Carte et curseur aux couleurs du site : itinéraire blanc, flèche blanche dans un rond noir.
    @MainActor private func styleMap() {
        guard embedded, !styledMap, let map = navigationController?.navigationMapView else { return }
        styledMap = true
        let route = UIColor.white
        let orange = UIColor(red: 255 / 255, green: 140 / 255, blue: 40 / 255, alpha: 1)
        let red = UIColor(red: 239 / 255, green: 68 / 255, blue: 68 / 255, alpha: 1)
        // Bord bleu autour de la ligne blanche : la couleur d'origine du module.
        let casing = UIColor(red: 47 / 255, green: 122 / 255, blue: 198 / 255, alpha: 1)
        let colors: [(String, UIColor)] = [
            ("routeColor", route), ("routeLineColor", route), ("mainRouteColor", route), ("trafficUnknownColor", route), ("trafficLowColor", route), ("trafficModerateColor", orange),
            ("trafficHeavyColor", red), ("trafficSevereColor", red), ("routeCasingColor", casing),
            ("maneuverArrowColor", .clear), ("maneuverArrowStrokeColor", .clear),
            ("traversedRouteColor", UIColor(white: 1, alpha: 0.15))
        ]
        for (key, color) in colors {
            let setter = NSSelectorFromString("set" + key.prefix(1).uppercased() + key.dropFirst() + ":")
            if map.responds(to: setter) { map.setValue(color, forKey: key) }
        }
        applyPuck()
    }

    /// Logo Mapbox et « i » hors de l'écran, comme sur l'accueil. Le module de guidage les replace parfois : on revérifie.
    @MainActor private func hideMapMarks() {
        guard embedded, let map = navigationController?.navigationMapView?.mapView else { return }
        let away = CGPoint(x: -9999, y: -9999)
        if map.ornaments.options.logo.margins != away { map.ornaments.options.logo.margins = away }
        if map.ornaments.options.attributionButton.margins != away { map.ornaments.options.attributionButton.margins = away }
    }

    /// Flèche blanche dans un rond noir (même dessin pour le curseur fixe et pour le curseur du SDK).
    private func makeArrowImage() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 48, height: 48)).image { _ in
            let disc = UIBezierPath(ovalIn: CGRect(x: 2.5, y: 2.5, width: 43, height: 43))
            UIColor.black.setFill(); disc.fill()
            UIColor.white.setStroke(); disc.lineWidth = 2.6; disc.stroke()
            let path = UIBezierPath()
            path.move(to: CGPoint(x: 24, y: 12)); path.addLine(to: CGPoint(x: 33.4, y: 32.9))
            path.addLine(to: CGPoint(x: 24, y: 27.1)); path.addLine(to: CGPoint(x: 14.6, y: 32.9)); path.close()
            UIColor.white.setFill(); path.fill()
        }
    }

    /// Caméra pilotée : le curseur est une flèche fixe à l'écran (le SDK ne dessine pas le sien).
    /// Caméra libre (le chauffeur a déplacé la carte) : on rend le curseur du SDK, posé sur la carte.
    @MainActor private func applyPuck() {
        guard embedded, let map = navigationController?.navigationMapView else { return }
        if ownCamera {
            map.puckType = nil
            fixedArrow?.isHidden = false
        } else {
            let arrow = makeArrowImage()
            map.puckType = .puck2D(Puck2DConfiguration(topImage: arrow, bearingImage: arrow, scale: .constant(1.0)))
            fixedArrow?.isHidden = true
        }
    }

    @MainActor private var themeTimer: Timer?
    @MainActor private var themeTicks = 0
    @MainActor private var themeRevealed = false

    /// Habille la bannière du guidage aux couleurs du site (fond noir, texte et distance en blanc).
    @MainActor @discardableResult private func themeNavigationUI() -> Bool {
        guard embedded, let root = navigationController?.view else { return false }
        var sawText = false
        let background = UIColor.black
        let muted = UIColor(red: 170 / 255, green: 176 / 255, blue: 189 / 255, alpha: 1)
        func isLight(_ color: UIColor?) -> Bool {
            guard let color else { return false }
            var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
            guard color.getRed(&r, green: &g, blue: &b, alpha: &a) else {
                var w: CGFloat = 0
                return color.getWhite(&w, alpha: &a) && w > 0.85 && a > 0.5
            }
            return a > 0.5 && r > 0.85 && g > 0.85 && b > 0.85
        }
        func walk(_ view: UIView) {
            let frame = view.convert(view.bounds, to: root)
            if frame.minY < 380 {
                let name = NSStringFromClass(type(of: view))
                if isLight(view.backgroundColor) { view.backgroundColor = background }
                if let label = view as? UILabel {
                    if !(label.text ?? "").isEmpty { sawText = true }
                    let size = label.font.pointSize
                    if name.contains("Distance") { label.textColor = .white }
                    else if size >= 22 { label.textColor = .white }
                    else { label.textColor = muted }
                }
                if view.responds(to: NSSelectorFromString("setPrimaryColor:")) {
                    view.setValue(UIColor.white, forKey: "primaryColor")
                    if view.responds(to: NSSelectorFromString("setSecondaryColor:")) {
                        view.setValue(muted, forKey: "secondaryColor")
                    }
                    view.setNeedsDisplay()
                }
            }
            for sub in view.subviews { walk(sub) }
        }
        walk(root)
        compactBanner(in: root)
        return sawText
    }

    /// Bandeau du haut : caché, la page web affiche le sien.
    @MainActor private weak var bannerView: UIView?
    @MainActor private func compactBanner(in root: UIView) {
        if bannerView == nil {
            var queue: [(UIView, Int)] = root.subviews.map { ($0, 1) }
            while !queue.isEmpty {
                let (v, depth) = queue.removeFirst()
                let f = v.convert(v.bounds, to: root)
                let name = NSStringFromClass(type(of: v))
                if name.contains("Banner"), f.minY < 120, f.width > root.bounds.width * 0.8, f.height > 60, f.height < 320 {
                    bannerView = v; break
                }
                if depth < 4 { queue.append(contentsOf: v.subviews.map { ($0, depth + 1) }) }
            }
        }
        // Le bandeau natif est remplacé par celui de la page web (mêmes informations) : on le cache.
        guard let banner = bannerView else { return }
        banner.alpha = 0
        banner.isUserInteractionEnabled = false
    }

    @MainActor private var focusLine: CGFloat = 0
    @MainActor private var soundTransform: CGAffineTransform?
    @MainActor private var displayLink: CADisplayLink?

    /// Le SDK remet parfois le bouton du son à sa place d'origine ou le masque une fraction de seconde : on le replace à chaque image.
    @MainActor @objc private func pinSound() {
        guard embedded, let keep = soundButton else { return }
        if keep.alpha != 0 { keep.alpha = 0 }
        if let mine = mySound { mine.superview?.bringSubviewToFront(mine) }
    }
    @MainActor private var nearTarget = false
    @MainActor private var startCoord: CLLocationCoordinate2D?

    /// Déjà sur place : le guidage n'a pas de trajet à suivre, on centre la carte sur la position du chauffeur.
    @MainActor private func centerOnUser() {
        guard embedded, nearTarget, !ownCamera, let c = startCoord, let nav = navigationController?.navigationMapView else { return }
        nav.navigationCamera.stop()
        nav.mapView.mapboxMap.setCamera(to: CameraOptions(center: c, zoom: 17, bearing: 0, pitch: 0))
    }
    @MainActor private var bannerBottom: CGFloat = 175
    @MainActor private var touchSpy: UILongPressGestureRecognizer?

    @MainActor private func applyPassThrough(interactive: Bool, holes: [CGRect]) {
        guard embedded, let web = bridge?.webView, let nav = navigationController else {
            NavPassThrough.enabled = false; return
        }
        let top: CGFloat = bannerBottom
        NavPassThrough.rect = CGRect(x: 0, y: top, width: web.bounds.width, height: max(0, focusLine - top))
        NavPassThrough.holes = holes
        NavPassThrough.navView = nav.view
        NavPassThrough.enabled = interactive && focusLine > top && !nav.view.isHidden
    }

    @objc func recenter(_ call: CAPPluginCall) {
        if StrasDriveNavigationPlugin.nativeControlled { call.resolve(); return }
        performRecenter { call.resolve() }
    }

    /// Dix fois par seconde pendant le guidage : couleurs du site, caméra, radars et bandeau.
    @MainActor private func startThemeTimer() {
        themeTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                self.themeTicks += 1
                self.applyCamera()
                if self.ownCamera { self.navigationController?.navigationMapView?.navigationCamera.stop() }
                self.trimFloatingButtons()
                if self.themeTicks == 5 { self.styleMap() }
                if self.themeTicks % 4 == 1 { self.hideMapMarks() }
                if self.nearTarget && [3, 10, 25, 50].contains(self.themeTicks) { self.centerOnUser() }
                if self.themeTicks == 8 || self.themeTicks % 60 == 0 { self.renderRadars() }
                if self.themeTicks >= 5 && self.themeTicks % 4 == 0 { self.publishBanner() }
                if self.themeTicks > 5 && self.themeTicks % 2 == 0 { self.paintRoute() }
                if abs(self.slotRect.minY - self.sentSlot.minY) > 2 || abs(self.slotRect.minX - self.sentSlot.minX) > 2 {
                    self.sentSlot = self.slotRect
                    self.emit("slot", data: self.slotPayload())
                }
                if !self.themeRevealed {
                    let themed = self.themeNavigationUI()
                    if (themed && self.themeTicks >= 6) || self.themeTicks >= 40 {
                        self.themeRevealed = true
                        // La carte apparaît sous l'écran de chargement, qui s'efface ensuite.
                        UIView.animate(withDuration: 0.2) { self.navigationController?.view.alpha = 1 }
                        StartupCover.shared.finish()
                    }
                } else if self.themeTicks % 8 == 0 {
                    self.themeNavigationUI()
                }
            }
        }
    }

    func performRecenter(_ resolve: @escaping () -> Void) {
        Task { @MainActor in
            self.ownCamera = true
            self.applyPuck()
            self.navigationController?.navigationMapView?.navigationCamera.stop()
            self.applyCamera()
            self.trimFloatingButtons()
            for delay in [0.1, 0.4, 1.0] {
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                    Task { @MainActor in self.trimFloatingButtons() }
                }
            }
            resolve()
        }
    }

    /// Premier toucher de la carte : la caméra arrête de suivre, la page affiche « Recentrer ».
    @MainActor @objc private func mapTouched(_ gesture: UILongPressGestureRecognizer) {
        guard gesture.state == .began, let nav = navigationController else { return }
        // Un appui sur le bouton du son n'est pas un geste sur la carte : la caméra continue de suivre.
        if NavPassThrough.soundFrame.contains(gesture.location(in: nav.view)) { return }
        if let hit = nav.view.hitTest(gesture.location(in: nav.view), with: nil) {
            var view: UIView? = hit
            while let v = view { if v is UIControl { return }; view = v.superview }
        }
        nav.navigationMapView?.navigationCamera.stop()
        ownCamera = false
        applyPuck()
        trimFloatingButtons()
        emit("userMoved", data: slotPayload())
    }


    // MARK: Caméra pilotée (curseur fixe, sans retard, sans cadrage du virage)
    @MainActor private var ownCamera = true
    @MainActor private var fixedArrow: UIImageView?
    @MainActor private var camLink: CADisplayLink?
    @MainActor private var camCenter: CLLocationCoordinate2D?
    @MainActor private var camBearing: CLLocationDirection = 0
    @MainActor private var camZoom: Double = 17
    @MainActor private var camFocusY: CGFloat = 0
    @MainActor private var camLastFrame: CFTimeInterval = 0
    @MainActor private var lastFix: CLLocation?
    @MainActor private var lastFixAt: CFTimeInterval = 0
    @MainActor private var lastFraction: Double = 0
    @MainActor private var camStartedAt: CFTimeInterval = 0
    @MainActor private var lastProgressEmit: CFTimeInterval = 0

    /// Position, cap et avancement sur l'itinéraire donnés par le SDK à chaque mise à jour.
    public func navigationViewController(_ navigationViewController: NavigationViewController, didUpdate progress: RouteProgress, with location: CLLocation, rawLocation: CLLocation) {
        let fraction = progress.fractionTraveled
        let remainingSeconds = progress.durationRemaining
        let remainingMeters = progress.distanceRemaining
        // Voies à l'approche du prochain carrefour (Mapbox ne les donne qu'à l'approche, et seulement quand il les connaît).
        var lanes: [[String: Any]] = []
        for component in progress.currentLegProgress.currentStepProgress.currentVisualInstruction?.tertiaryInstruction?.components ?? [] {
            if case .lane(let indications, let isUsable, let preferred) = component {
                lanes.append(["ways": indications.descriptions, "on": isUsable, "go": preferred?.rawValue ?? ""])
            }
        }
        let laneList = lanes
        let shape = progress.route.shape?.coordinates ?? []
        Task { @MainActor in
            self.lastFix = location
            self.lastFixAt = CACurrentMediaTime()
            self.lastFraction = fraction
            self.loadDashes(shape)
            if fraction < 0.999 { self.routeMeters = max(1, remainingMeters / (1 - fraction)) }
            if !self.ownCamera || self.shownFraction > fraction + 0.02 { self.shownFraction = fraction; self.paintRoute() }
            // Temps et distance restants pour le volet natif (au plus une fois par seconde).
            let now = CACurrentMediaTime()
            if now - self.lastProgressEmit >= 1 {
                self.lastProgressEmit = now
                var data: [String: Any] = ["durationRemaining": remainingSeconds, "distanceRemaining": remainingMeters, "speed": max(0, location.speed) * 3.6, "lanes": laneList]
                if let limit = self.navigationController?.navigationView.speedLimitView.speedLimit?.converted(to: .kilometersPerHour).value,
                   limit.isFinite, limit > 0 { data["limit"] = limit }
                self.emit("progress", data: data)
            }
        }
    }

    @MainActor private func startOwnCamera() {
        camLink?.invalidate()
        ownCamera = true
        camCenter = nil
        camLastFrame = 0
        camStartedAt = CACurrentMediaTime()
        lastFix = nil
        lastFraction = 0
        shownFraction = 0
        dashes = []; dashKey = ""; firstDash = -1
        if fixedArrow == nil {
            let view = UIImageView(image: makeArrowImage())
            view.isUserInteractionEnabled = false
            fixedArrow = view
        }
        if let nav = navigationController?.view, let arrow = fixedArrow, arrow.superview !== nav {
            arrow.frame = CGRect(x: 0, y: 0, width: 48, height: 48)
            nav.addSubview(arrow)
        }
        let link = CADisplayLink(target: self, selector: #selector(driveCamera(_:)))
        link.add(to: .main, forMode: .common)
        camLink = link
    }

    @MainActor private func stopOwnCamera() {
        camLink?.invalidate()
        camLink = nil
        fixedArrow?.removeFromSuperview()
        fixedArrow = nil
        camCenter = nil
        lastFix = nil
    }

    /// Chaque image : la caméra se cale sur la position (avancée selon la vitesse entre deux mises à jour GPS),
    /// le cap suit la route, et le curseur reste au même point de l'écran.
    @MainActor @objc private func driveCamera(_ link: CADisplayLink) {
        guard embedded, ownCamera, focusLine > 0, let nav = navigationController,
              let map = nav.navigationMapView?.mapView.mapboxMap else { return }
        let now = CACurrentMediaTime()
        let dt = camLastFrame == 0 ? 1.0 / 60 : min(0.1, now - camLastFrame)
        camLastFrame = now

        // Sans aucune position du SDK après 4 s, on rend la main à la caméra d'origine.
        guard let fix = lastFix else {
            if now - camStartedAt > 4 {
                ownCamera = false
                applyPuck()
                nav.navigationMapView?.navigationCamera.update(cameraState: .following)
                return
            }
            if let c = startCoord, camCenter == nil { camCenter = c }
            if let c = camCenter { place(map: map, nav: nav, center: c, dt: dt, speed: 0) }
            return
        }

        // Position estimée : dernier point + vitesse × temps écoulé, dans le sens de la route.
        var lat = fix.coordinate.latitude, lon = fix.coordinate.longitude
        let speed = max(0, fix.speed)
        if fix.course >= 0 { camBearingTarget = fix.course }
        let elapsed = min(1.2, now - lastFixAt)
        if speed > 0.8 {
            let d = speed * elapsed
            let rad = camBearingTarget * .pi / 180
            lat += d * cos(rad) / 111_320
            lon += d * sin(rad) / (111_320 * max(0.2, cos(lat * .pi / 180)))
        }
        let target = CLLocationCoordinate2D(latitude: lat, longitude: lon)
        if camCenter == nil { camBearing = camBearingTarget }
        if let current = camCenter {
            let k = 1 - exp(-dt / 0.12)
            camCenter = CLLocationCoordinate2D(latitude: current.latitude + (target.latitude - current.latitude) * k,
                                               longitude: current.longitude + (target.longitude - current.longitude) * k)
        } else {
            camCenter = target
        }
        place(map: map, nav: nav, center: camCenter ?? target, dt: dt, speed: speed)
        let estimated = min(0.99, lastFraction + (speed > 0.8 ? speed * elapsed / routeMeters : 0))
        shownFraction = max(shownFraction, shownFraction + (estimated - shownFraction) * (1 - exp(-dt / 0.12)))
        if now - lastPaint > 0.1 { lastPaint = now; paintRoute() }
    }

    @MainActor private var camBearingTarget: CLLocationDirection = 0

    @MainActor private func place(map: MapboxMap, nav: NavigationViewController, center: CLLocationCoordinate2D, dt: Double, speed: Double) {
        // Cap : on tourne vers le cap de la route par le plus court chemin.
        var diff = camBearingTarget - camBearing
        while diff > 180 { diff -= 360 }
        while diff < -180 { diff += 360 }
        camBearing += diff * (1 - exp(-dt / 0.25))
        camBearing = camBearing.truncatingRemainder(dividingBy: 360)
        if camBearing < 0 { camBearing += 360 }
        // Zoom : plus large quand on roule vite, stable sinon.
        let kmh = speed * 3.6
        let zoomTarget = 17.4 - min(1.4, max(0, (kmh - 20) / 60) * 1.4)
        camZoom += (zoomTarget - camZoom) * (1 - exp(-dt / 1.2))
        // Point fixe du curseur : centré à l'horizontale, à 72 % de la zone visible (sous la bannière, au-dessus du volet).
        let height = nav.view.bounds.height
        guard height > 0 else { return }
        let targetY = bannerBottom + 0.72 * max(0, focusLine - bannerBottom)
        if camFocusY == 0 { camFocusY = targetY }
        camFocusY += (targetY - camFocusY) * (1 - exp(-dt / 0.2))
        var top: CGFloat = 0, bottom: CGFloat = 0
        if camFocusY >= height / 2 { top = 2 * camFocusY - height } else { bottom = height - 2 * camFocusY }
        map.setCamera(to: CameraOptions(center: center,
                                        padding: UIEdgeInsets(top: top, left: 0, bottom: bottom, right: 0),
                                        zoom: CGFloat(camZoom), bearing: camBearing, pitch: 45))
        if let arrow = fixedArrow {
            if arrow.superview !== nav.view { nav.view.addSubview(arrow) }
            arrow.center = CGPoint(x: nav.view.bounds.width / 2, y: camFocusY)
        }
    }

    /// Style Waze : le curseur reste à ~70 % de la zone visible (entre la bannière et le volet du bas),
    /// caméra fixe, sans décalage vers le virage suivant.
    @MainActor private func applyCamera() {
        guard embedded, focusLine > 0, let nav = navigationController,
              let source = nav.navigationMapView?.navigationCamera.viewportDataSource as? MobileViewportDataSource else { return }
        let height = nav.view.bounds.height
        guard height > 0 else { return }
        let bannerBottom = self.bannerBottom
        let target = bannerBottom + 0.72 * max(0, focusLine - bannerBottom)
        var top: CGFloat = 0, bottom: CGFloat = 0
        if target >= height / 2 { top = 2 * target - height } else { bottom = height - 2 * target }
        source.options.followingCameraOptions.paddingUpdatesAllowed = false
        source.options.followingCameraOptions.geometryFramingAfterManeuver.enabled = false
        source.currentNavigationCameraOptions.followingCamera.padding = UIEdgeInsets(top: top, left: 0, bottom: bottom, right: 0)
    }

    /// Zone du guidage intégré : sous la fiche passager, au-dessus du volet web du bas.
    @MainActor private func embeddedFrame(in presenter: UIViewController) -> CGRect {
        let area = bridge?.webView?.bounds ?? presenter.view.bounds
        return CGRect(x: area.minX, y: area.minY + insetTop, width: area.width,
                      height: max(0, area.height - insetTop - insetBottom))
    }

    /// Retire le guidage intégré et rend à la page web son fond d'origine.
    @MainActor private func tearDownEmbedded() {
        if let controller = navigationController, controller.parent != nil {
            controller.willMove(toParent: nil)
            controller.view.removeFromSuperview()
            controller.removeFromParent()
        }
        themeTimer?.invalidate()
        themeTimer = nil
        NavPassThrough.enabled = false
        NavPassThrough.navView = nil
        NavPassThrough.soundView = nil
        stopOwnCamera()
        displayLink?.invalidate()
        displayLink = nil
        soundTransform = nil
        mySound?.removeFromSuperview()
        mySound = nil
        activeKey = nil
        nearTarget = false
        soundButton = nil
        styledMap = false
        radarManager = nil
        lastBannerKey = ""
        slotRect = .zero
        sentSlot = .zero
        bannerView = nil
        if let spy = touchSpy { spy.view?.removeGestureRecognizer(spy); touchSpy = nil }
        if let tap = tapForwarder {
            bridge?.webView?.removeGestureRecognizer(tap)
            tapForwarder = nil
        }
        if let saved = savedWebState, let web = bridge?.webView {
            web.isOpaque = saved.opaque
            web.backgroundColor = saved.color
            web.scrollView.backgroundColor = saved.scroll
            bridge?.viewController?.view.backgroundColor = saved.host
        }
        savedWebState = nil
        embedded = false
    }

    // Le chauffeur ferme le guidage avec la croix : on prévient la page web.
    public func navigationViewControllerDidDismiss(_ navigationViewController: NavigationViewController, byCanceling canceled: Bool) {
        Task { @MainActor in
            guard self.embedded else { return }
            self.tearDownEmbedded()
            self.navigationController = nil
            self.provider = nil
            self.generation = UUID()
            self.emit("closed", data: ["canceled": canceled])
        }
    }

    @objc func layout(_ call: CAPPluginCall) {
        if StrasDriveNavigationPlugin.nativeControlled { call.resolve(); return }
        var holes: [CGRect] = []
        if let list = call.options["holes"] as? [[String: Any]] {
            for d in list {
                func num(_ k: String) -> CGFloat { CGFloat((d[k] as? NSNumber)?.doubleValue ?? 0) }
                holes.append(CGRect(x: num("x"), y: num("y"), width: num("w"), height: num("h")))
            }
        }
        applyLayout(top: CGFloat(call.getDouble("top") ?? 0), bottom: CGFloat(call.getDouble("bottom") ?? 0),
                    focus: CGFloat(call.getDouble("focus") ?? 0), bannerBottom: CGFloat(call.getDouble("bannerBottom") ?? 0),
                    interactive: call.getBool("interactive") ?? false, holes: holes, done: { call.resolve() })
    }

    func applyLayout(top: CGFloat, bottom: CGFloat, focus: CGFloat, bannerBottom bannerBottomValue: CGFloat,
                     interactive: Bool, holes initialHoles: [CGRect], done: @escaping () -> Void) {
        var holes = initialHoles
        Task { @MainActor in
            self.insetTop = top
            self.insetBottom = bottom
            if focus > 0 { self.focusLine = focus }
            if bannerBottomValue > 0 { self.bannerBottom = bannerBottomValue }
            if self.embedded, let controller = self.navigationController, let presenter = self.bridge?.viewController {
                controller.view.frame = self.embeddedFrame(in: presenter)
                self.trimFloatingButtons()
                self.applyCamera()
                if self.slotRect != .zero, !StrasDriveNavigationPlugin.nativeControlled { holes.append(self.slotRect.insetBy(dx: -4, dy: -4)) }
                self.applyPassThrough(interactive: interactive, holes: holes)
            }
            done()
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        if StrasDriveNavigationPlugin.nativeControlled { call.resolve(); return }
        guard let a = call.getDouble("originLat"), let b = call.getDouble("originLng"),
              let c = call.getDouble("destinationLat"), let d = call.getDouble("destinationLng") else {
            call.reject("Invalid coordinates"); return
        }
        performStart(a: a, b: b, c: c, d: d, wantsEmbedded: call.getBool("embedded") ?? false,
                     top: CGFloat(call.getDouble("top") ?? 0), bottom: CGFloat(call.getDouble("bottom") ?? 0),
                     focus: CGFloat(call.getDouble("focus") ?? 0), key: call.getString("key") ?? "",
                     resolve: { call.resolve() }, reject: { call.reject($0) })
    }

    func performStart(a: Double, b: Double, c: Double, d: Double, wantsEmbedded: Bool, top: CGFloat, bottom: CGFloat,
                      focus: CGFloat, key: String, resolve: @escaping () -> Void, reject: @escaping (String) -> Void) {
        guard CLLocationCoordinate2DIsValid(.init(latitude: a, longitude: b)),
              CLLocationCoordinate2DIsValid(.init(latitude: c, longitude: d)) else {
            reject("Invalid coordinates"); return
        }
        Task { @MainActor in
            if focus > 0 { self.focusLine = focus }
            self.nearTarget = CLLocation(latitude: a, longitude: b).distance(from: CLLocation(latitude: c, longitude: d)) < 60
            self.startCoord = CLLocationCoordinate2D(latitude: a, longitude: b)
            // Même course, même destination : on réaffiche le guidage déjà en cours (retour d'un autre onglet).
            if self.embedded, !key.isEmpty, self.activeKey == key, let existing = self.navigationController {
                existing.view.isHidden = false
                self.applyCamera()
                self.applyPassThrough(interactive: true, holes: [])
                resolve(); return
            }
            guard !self.pending, self.navigationController == nil,
                  let presenter = self.bridge?.viewController,
                  presenter.viewIfLoaded?.window != nil,
                  presenter.presentedViewController == nil else {
                reject("Navigation or another screen already active"); return
            }
            guard let token = Bundle.main.object(forInfoDictionaryKey: "MBXAccessToken") as? String,
                  token.hasPrefix("pk.") else {
                reject("Missing Mapbox public token"); return
            }
            self.pending = true
            let id = UUID()
            self.generation = id
            let provider = self.navProvider()
            self.provider = provider
            let navigation = provider.mapboxNavigation
            let from = CLLocationCoordinate2D(latitude: a, longitude: b), to = CLLocationCoordinate2D(latitude: c, longitude: d)
            var ready: Task<NavigationRoutes, any Error>?
            if let p = self.prepared, abs(p.lat - c) < 0.00001, abs(p.lng - d) < 0.00001, Date().timeIntervalSince(p.at) < 25 { ready = p.task }
            self.prepared = nil
            var result = await (ready ?? self.routes(from: from, to: to)).result
            // Le calcul fait d'avance a échoué : on recommence normalement.
            if ready != nil, case .failure = result { result = await self.routes(from: from, to: to).result }
            guard self.generation == id else {
                reject("Navigation cancelled"); return
            }
            self.pending = false
            switch result {
            case .failure(let error):
                self.provider = nil
                reject(error.localizedDescription)
            case .success(let routes):
                guard presenter.viewIfLoaded?.window != nil,
                      presenter.presentedViewController == nil else {
                    self.provider = nil
                    reject("Navigation screen unavailable"); return
                }
                let options = NavigationOptions(
                    mapboxNavigation: navigation,
                    voiceController: provider.routeVoiceController,
                    eventsManager: provider.eventsManager(),
                    styles: [StrasDriveStyle()]
                )
                let controller = NavigationViewController(navigationRoutes: routes, navigationOptions: options)
                controller.modalPresentationStyle = .fullScreen
                controller.routeLineTracksTraversal = true
                // Pas de notifications du guidage (manœuvres) quand l'app passe en arrière-plan.
                controller.sendsNotifications = false
                // Le panneau du module reste caché : la limitation est dessinée par l'app (voir SpeedLimitTab).
                controller.showsSpeedLimits = false
                self.navigationController = controller
                if wantsEmbedded, let web = self.bridge?.webView {
                    // Guidage derrière la page web (rendue transparente) : la fiche passager,
                    // Pause/Annuler et le volet du bas restent affichés par la page.
                    controller.delegate = self
                    self.embedded = true
                    self.insetTop = top
                    self.insetBottom = bottom
                    self.savedWebState = (web.isOpaque, web.backgroundColor, web.scrollView.backgroundColor, presenter.view.backgroundColor)
                    presenter.view.backgroundColor = UIColor(red: 8 / 255, green: 9 / 255, blue: 12 / 255, alpha: 1)
                    web.isOpaque = false
                    web.backgroundColor = .clear
                    web.scrollView.backgroundColor = .clear
                    presenter.addChild(controller)
                    controller.view.frame = self.embeddedFrame(in: presenter)
                    // La vue du contrôleur Capacitor EST la WKWebView : on glisse le guidage tout au fond de ses sous-vues,
                    // derrière le contenu web (rendu transparent), pour que la fiche passager et le volet restent visibles.
                    controller.overrideUserInterfaceStyle = .dark
                    web.insertSubview(controller.view, at: 0)
                    self.activeKey = key.isEmpty ? nil : key
                    NavPassThrough.install(on: web)
                    let spy = UILongPressGestureRecognizer(target: self, action: #selector(self.mapTouched(_:)))
                    spy.minimumPressDuration = 0
                    spy.cancelsTouchesInView = false
                    spy.delegate = self
                    controller.view.addGestureRecognizer(spy)
                    self.touchSpy = spy
                    self.applyPassThrough(interactive: true, holes: [])
                    controller.view.alpha = 0 // caché jusqu'à ce que la bannière soit aux couleurs du site
                    self.themeTimer?.invalidate()
                    self.themeTicks = 0
                    self.themeRevealed = false
                    self.startThemeTimer()
                    self.startOwnCamera()
                    self.displayLink?.invalidate()
                    let link = CADisplayLink(target: self, selector: #selector(self.pinSound))
                    link.add(to: .main, forMode: .common)
                    self.displayLink = link
                    for delay in [0.3, 1.0, 2.5, 5.0] {
                        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                            Task { @MainActor in self.trimFloatingButtons() }
                        }
                    }
                    controller.didMove(toParent: presenter)
                    resolve()
                } else {
                    presenter.present(controller, animated: true) { resolve() }
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        if StrasDriveNavigationPlugin.nativeControlled { call.resolve(); return }
        performStop { call.resolve() }
    }

    func performStop(_ resolve: @escaping () -> Void) {
        Task { @MainActor in
            self.generation = UUID()
            self.pending = false
            if self.embedded {
                self.tearDownEmbedded()
                self.navigationController = nil
                self.provider = nil
                resolve()
            } else if let controller = self.navigationController {
                controller.dismiss(animated: true) {
                    self.navigationController = nil
                    self.provider = nil
                    resolve()
                }
            } else {
                self.provider = nil
                resolve()
            }
        }
    }
}
