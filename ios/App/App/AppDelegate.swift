import UIKit
import Capacitor
import ActivityKit
import CoreLocation
import MapboxNavigationCore
import MapboxNavigationUIKit
import MapboxMaps
import UserNotifications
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
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
}

// Controller unique pour enregistrer les plugins Capacitor
class StrasDriveBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StrasDriveSecurityPlugin())
        bridge?.registerPluginInstance(StrasDriveNavigationPlugin())
        #if canImport(LiveActivityPlugin)
        bridge?.registerPluginInstance(StrasDriveOffersPlugin())
        #endif
    }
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
                let (data, response) = try await URLSession.shared.data(for: request)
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
    static var installed = false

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
            if enabled, let nav = navView, rect.contains(point), !holes.contains(where: { $0.contains(point) }) {
                let converted = view.convert(point, to: nav)
                if let target = nav.hitTest(converted, with: event) { return target }
            }
            return original(view, selector, point, event)
        }
        class_replaceMethod(cls, selector, imp_implementationWithBlock(block), method_getTypeEncoding(method))
    }
}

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

    public override func load() {
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.suspendForBackground() }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.resumeFromBackground() }
        }
    }

    /// App en arrière-plan : plus de guidage, plus de voix, plus de notification de trajet.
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
        notifyListeners("suspended", data: [:])
    }

    /// Retour dans l'app : la page relance le guidage.
    @MainActor private func resumeFromBackground() {
        guard suspended else { return }
        suspended = false
        notifyListeners("resume", data: [:])
    }

    @objc func hide(_ call: CAPPluginCall) {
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
        // Le bouton du son descend d'un cran : la place libre au-dessus est celle de « Recentrer ».
        keep.transform = .identity
        let base = frameOf(keep)
        if focusLine > 0 {
            // Bas à gauche, juste au-dessus du volet ; « Recentrer » (page web) se pose juste au-dessus.
            let bottomY = focusLine - 6 - base.height
            keep.transform = CGAffineTransform(translationX: 12 - base.minX, y: bottomY - base.minY)
            slotRect = CGRect(x: 12, y: bottomY - 10 - base.height, width: base.width, height: base.height)
        } else {
            keep.transform = CGAffineTransform(translationX: 0, y: base.height + 10)
            slotRect = base
        }
        keep.backgroundColor = UIColor(red: 14 / 255, green: 17 / 255, blue: 23 / 255, alpha: 1)
        keep.layer.borderWidth = 1.5
        keep.layer.borderColor = UIColor(red: 46 / 255, green: 52 / 255, blue: 66 / 255, alpha: 1).cgColor
        keep.tintColor = .white
    }

    @MainActor private func slotPayload() -> [String: Any] {
        ["x": slotRect.minX, "y": slotRect.minY, "w": slotRect.width, "h": slotRect.height]
    }

    /// Itinéraire doré (même couleur que le curseur) : on force la couleur des couches de trait de l'itinéraire.
    @MainActor private func paintRoute() {
        guard embedded, let map = navigationController?.navigationMapView?.mapView.mapboxMap else { return }
        for info in map.allLayerIdentifiers where info.type == .line {
            let id = info.id.lowercased()
            guard id.contains("route"), !id.contains("case"), !id.contains("casing"),
                  !id.contains("alt"), !id.contains("restricted") else { continue }
            try? map.setLayerProperty(for: info.id, property: "line-gradient",
                                      value: ["interpolate", ["linear"], ["line-progress"], 0, "#f5b800", 1, "#f5b800"])
            try? map.setLayerProperty(for: info.id, property: "line-color", value: "#f5b800")
        }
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
        notifyListeners("banner", data: ["street": street, "distance": distance, "arrow": arrow])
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

    /// Carte et curseur aux couleurs du site : itinéraire doré, curseur doré.
    @MainActor private func styleMap() {
        guard embedded, !styledMap, let map = navigationController?.navigationMapView else { return }
        styledMap = true
        let gold = UIColor(red: 245 / 255, green: 184 / 255, blue: 0, alpha: 1)
        let orange = UIColor(red: 255 / 255, green: 140 / 255, blue: 40 / 255, alpha: 1)
        let red = UIColor(red: 239 / 255, green: 68 / 255, blue: 68 / 255, alpha: 1)
        let casing = UIColor(red: 120 / 255, green: 84 / 255, blue: 0, alpha: 1)
        let colors: [(String, UIColor)] = [
            ("routeColor", gold), ("routeLineColor", gold), ("mainRouteColor", gold), ("trafficUnknownColor", gold), ("trafficLowColor", gold), ("trafficModerateColor", orange),
            ("trafficHeavyColor", red), ("trafficSevereColor", red), ("routeCasingColor", casing),
            ("traversedRouteColor", UIColor(white: 1, alpha: 0.15))
        ]
        for (key, color) in colors {
            let setter = NSSelectorFromString("set" + key.prefix(1).uppercased() + key.dropFirst() + ":")
            if map.responds(to: setter) { map.setValue(color, forKey: key) }
        }
        let size = CGSize(width: 56, height: 56)
        let arrow = UIGraphicsImageRenderer(size: size).image { _ in
            let path = UIBezierPath()
            path.move(to: CGPoint(x: 28, y: 4))
            path.addLine(to: CGPoint(x: 50, y: 50))
            path.addLine(to: CGPoint(x: 28, y: 38))
            path.addLine(to: CGPoint(x: 6, y: 50))
            path.close()
            gold.setFill(); path.fill()
            UIColor(red: 8 / 255, green: 9 / 255, blue: 12 / 255, alpha: 1).setStroke()
            path.lineWidth = 3; path.lineJoinStyle = .round; path.stroke()
        }
        map.puckType = .puck2D(Puck2DConfiguration(topImage: arrow, bearingImage: arrow, scale: .constant(1.0)))
    }

    @MainActor private var themeTimer: Timer?
    @MainActor private var themeTicks = 0
    @MainActor private var themeRevealed = false

    /// Habille la bannière du guidage aux couleurs du site (fond sombre, texte clair, distance en doré).
    @MainActor @discardableResult private func themeNavigationUI() -> Bool {
        guard embedded, let root = navigationController?.view else { return false }
        var sawText = false
        let background = UIColor(red: 11 / 255, green: 13 / 255, blue: 18 / 255, alpha: 1)
        let gold = UIColor(red: 245 / 255, green: 184 / 255, blue: 0, alpha: 1)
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
                    if name.contains("Distance") { label.textColor = gold }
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
        Task { @MainActor in
            self.navigationController?.navigationMapView?.navigationCamera.update(cameraState: .following)
            self.applyCamera()
            self.trimFloatingButtons()
            for delay in [0.1, 0.4, 1.0] {
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                    Task { @MainActor in self?.trimFloatingButtons() }
                }
            }
            call.resolve()
        }
    }

    /// Premier toucher de la carte : la caméra arrête de suivre, la page affiche « Recentrer ».
    @MainActor @objc private func mapTouched(_ gesture: UILongPressGestureRecognizer) {
        guard gesture.state == .began, let nav = navigationController else { return }
        if let hit = nav.view.hitTest(gesture.location(in: nav.view), with: nil) {
            var view: UIView? = hit
            while let v = view { if v is UIControl { return }; view = v.superview }
        }
        nav.navigationMapView?.navigationCamera.stop()
        trimFloatingButtons()
        notifyListeners("userMoved", data: slotPayload())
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
        activeKey = nil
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
            self.notifyListeners("closed", data: ["canceled": canceled])
        }
    }

    @objc func layout(_ call: CAPPluginCall) {
        let top = CGFloat(call.getDouble("top") ?? 0), bottom = CGFloat(call.getDouble("bottom") ?? 0)
        let focus = CGFloat(call.getDouble("focus") ?? 0)
        let bannerBottomValue = CGFloat(call.getDouble("bannerBottom") ?? 0)
        let interactive = call.getBool("interactive") ?? false
        var holes: [CGRect] = []
        if let list = call.options["holes"] as? [[String: Any]] {
            for d in list {
                func num(_ k: String) -> CGFloat { CGFloat((d[k] as? NSNumber)?.doubleValue ?? 0) }
                holes.append(CGRect(x: num("x"), y: num("y"), width: num("w"), height: num("h")))
            }
        }
        Task { @MainActor in
            self.insetTop = top
            self.insetBottom = bottom
            if focus > 0 { self.focusLine = focus }
            if bannerBottomValue > 0 { self.bannerBottom = bannerBottomValue }
            if self.embedded, let controller = self.navigationController, let presenter = self.bridge?.viewController {
                controller.view.frame = self.embeddedFrame(in: presenter)
                self.trimFloatingButtons()
                self.applyCamera()
                // Le bouton « Recentrer » (emplacement libéré au-dessus du son) reste toujours touchable côté web.
                if self.slotRect != .zero { holes.append(self.slotRect.insetBy(dx: -4, dy: -4)) }
                self.applyPassThrough(interactive: interactive, holes: holes)
            }
            call.resolve()
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        guard let a = call.getDouble("originLat"), let b = call.getDouble("originLng"),
              let c = call.getDouble("destinationLat"), let d = call.getDouble("destinationLng"),
              CLLocationCoordinate2DIsValid(.init(latitude: a, longitude: b)),
              CLLocationCoordinate2DIsValid(.init(latitude: c, longitude: d)) else {
            call.reject("Invalid coordinates"); return
        }
        let wantsEmbedded = call.getBool("embedded") ?? false
        let top = CGFloat(call.getDouble("top") ?? 0), bottom = CGFloat(call.getDouble("bottom") ?? 0)
        let focus = CGFloat(call.getDouble("focus") ?? 0)
        let key = call.getString("key") ?? ""
        Task { @MainActor in
            if focus > 0 { self.focusLine = focus }
            // Même course, même destination : on réaffiche le guidage déjà en cours (retour d'un autre onglet).
            if self.embedded, !key.isEmpty, self.activeKey == key, let existing = self.navigationController {
                existing.view.isHidden = false
                self.applyCamera()
                self.applyPassThrough(interactive: true, holes: [])
                call.resolve(); return
            }
            guard !self.pending, self.navigationController == nil,
                  let presenter = self.bridge?.viewController,
                  presenter.viewIfLoaded?.window != nil,
                  presenter.presentedViewController == nil else {
                call.reject("Navigation or another screen already active"); return
            }
            guard let token = Bundle.main.object(forInfoDictionaryKey: "MBXAccessToken") as? String,
                  token.hasPrefix("pk.") else {
                call.reject("Missing Mapbox public token"); return
            }
            self.pending = true
            let id = UUID()
            self.generation = id
            let provider = MapboxNavigationProvider(coreConfig: .init(locationSource: .live, ttsConfig: .localOnly))
            self.provider = provider
            let navigation = provider.mapboxNavigation
            let options = NavigationRouteOptions(coordinates: [
                .init(latitude: a, longitude: b), .init(latitude: c, longitude: d)
            ])
            options.locale = Locale(identifier: "fr_FR")
            let request = navigation.routingProvider().calculateRoutes(options: options)
            let result = await request.result
            guard self.generation == id else {
                call.reject("Navigation cancelled"); return
            }
            self.pending = false
            switch result {
            case .failure(let error):
                self.provider = nil
                call.reject(error.localizedDescription)
            case .success(let routes):
                guard presenter.viewIfLoaded?.window != nil,
                      presenter.presentedViewController == nil else {
                    self.provider = nil
                    call.reject("Navigation screen unavailable"); return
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
                    self.themeTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
                        Task { @MainActor in
                            guard let self else { return }
                            self.themeTicks += 1
                            self.applyCamera()
                            self.trimFloatingButtons()
                            if self.themeTicks == 5 { self.styleMap() }
                            if self.themeTicks == 8 || self.themeTicks % 60 == 0 { self.renderRadars() }
                            if self.themeTicks >= 5 && self.themeTicks % 4 == 0 { self.publishBanner() }
                            if self.themeTicks > 5 && self.themeTicks % 5 == 0 { self.paintRoute() }
                            if abs(self.slotRect.minY - self.sentSlot.minY) > 2 || abs(self.slotRect.minX - self.sentSlot.minX) > 2 {
                                self.sentSlot = self.slotRect
                                self.notifyListeners("slot", data: self.slotPayload())
                            }
                            if !self.themeRevealed {
                                let themed = self.themeNavigationUI()
                                if (themed && self.themeTicks >= 6) || self.themeTicks >= 40 {
                                    self.themeRevealed = true
                                    UIView.animate(withDuration: 0.2) { self.navigationController?.view.alpha = 1 }
                                }
                            } else if self.themeTicks % 8 == 0 {
                                self.themeNavigationUI()
                            }
                        }
                    }
                    for delay in [0.3, 1.0, 2.5, 5.0] {
                        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                            Task { @MainActor in self?.trimFloatingButtons() }
                        }
                    }
                    controller.didMove(toParent: presenter)
                    call.resolve()
                } else {
                    presenter.present(controller, animated: true) { call.resolve() }
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        Task { @MainActor in
            self.generation = UUID()
            self.pending = false
            if self.embedded {
                self.tearDownEmbedded()
                self.navigationController = nil
                self.provider = nil
                call.resolve()
            } else if let controller = self.navigationController {
                controller.dismiss(animated: true) {
                    self.navigationController = nil
                    self.provider = nil
                    call.resolve()
                }
            } else {
                self.provider = nil
                call.resolve()
            }
        }
    }
}
