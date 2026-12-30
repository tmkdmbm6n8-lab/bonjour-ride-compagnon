
import SwiftUI
import WebKit
import Foundation
import Security
import CoreLocation
import SafariServices
import AVFoundation

typealias JSON = [String: Any]

// MARK: - Helpers JSON

extension Dictionary where Key == String, Value == Any {
    func s(_ key: String, _ fallback: String = "") -> String {
        if let v = self[key] as? String { return v }
        if let v = self[key] as? NSNumber { return v.stringValue }
        return fallback
    }
    func d(_ key: String, _ fallback: Double = 0) -> Double {
        if let v = self[key] as? Double { return v }
        if let v = self[key] as? NSNumber { return v.doubleValue }
        if let v = self[key] as? String, let n = Double(v) { return n }
        return fallback
    }
    func i(_ key: String, _ fallback: Int = 0) -> Int { Int(d(key, Double(fallback))) }
    func b(_ key: String) -> Bool { (self[key] as? Bool) ?? ((self[key] as? NSNumber)?.boolValue ?? false) }
    func o(_ key: String) -> JSON { (self[key] as? JSON) ?? [:] }
    func a(_ key: String) -> [JSON] { (self[key] as? [JSON]) ?? [] }
    func has(_ key: String) -> Bool { self[key] != nil && !(self[key] is NSNull) }
}

/// Dates et prix : créer un formateur est lent, on garde donc les mêmes. Une longue liste s'affiche sans bloquer l'écran.
enum Formats {
    private static let lock = NSLock()
    private static var patterns: [String: DateFormatter] = [:]
    private static let parsed = NSCache<NSString, NSDate>()
    private static let isoFine: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let isoPlain: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()
    static let money: NumberFormatter = {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = "EUR"
        f.locale = Locale(identifier: "fr_FR")
        return f
    }()

    static func iso(_ text: String) -> Date? {
        if text.isEmpty { return nil }
        let key = text as NSString
        if let known = parsed.object(forKey: key) { return known as Date }
        guard let date = isoFine.date(from: text) ?? isoPlain.date(from: text) else { return nil }
        parsed.setObject(date as NSDate, forKey: key)
        return date
    }

    static func text(_ date: Date, _ pattern: String, paris: Bool = true) -> String {
        let key = paris ? pattern : pattern + "|ici"
        lock.lock()
        defer { lock.unlock() }
        if let f = patterns[key] { return f.string(from: date) }
        let f = DateFormatter()
        f.locale = Locale(identifier: "fr_FR")
        if paris { f.timeZone = TimeZone(identifier: "Europe/Paris") }
        f.dateFormat = pattern
        patterns[key] = f
        return f.string(from: date)
    }
}

/// Réglages du son : ils peuvent bloquer un instant, donc jamais sur le fil de l'écran. Une seule file, dans l'ordre des demandes.
enum AppAudio {
    static let queue = DispatchQueue(label: "fr.strasdrive.audio", qos: .userInitiated)

    /// Réglage habituel : les sons passent même en mode silencieux, sans couper la musique. Rien pendant un appel.
    static func playback(activate: Bool = false) {
        queue.async {
            if callInProgress { return }
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            if activate { try? session.setActive(true) }
        }
    }
}

/// Temps accordé par iOS en arrière-plan.
final class BackgroundTime: @unchecked Sendable {
    var id = UIBackgroundTaskIdentifier.invalid
}

/// Même contenu qu'avant : rien à redessiner.
func sameJSON(_ a: JSON?, _ b: JSON?) -> Bool {
    switch (a, b) {
    case (nil, nil): return true
    case let (x?, y?): return (x as NSDictionary).isEqual(to: y)
    default: return false
    }
}

/// Arrêts d'une course, dans l'ordre : à venir, sur place (« arrivedAt »), passés (« leftAt »).
func stopHere(_ ride: JSON) -> JSON? { ride.a("stops").first { $0.has("arrivedAt") && !$0.has("leftAt") } }
func stopNext(_ ride: JSON) -> JSON? { ride.a("stops").first { !$0.has("arrivedAt") } }
/// Où va la voiture : le client, puis chaque arrêt, puis la destination. Pendant un arrêt, elle n'a pas bougé.
func rideTarget(_ ride: JSON) -> JSON {
    guard ride.s("status") == "in_progress" else { return ride.o("pickup") }
    return stopHere(ride) ?? stopNext(ride) ?? ride.o("dropoff")
}

func euro(_ value: Double) -> String {
    let f = Formats.money
    return f.string(from: NSNumber(value: value)) ?? String(format: "%.2f €", value)
}

func minutesLabel(_ seconds: Double) -> String {
    let m = Int((seconds / 60).rounded())
    if m < 60 { return "\(max(m, 1)) min" }
    return "\(m / 60) h \(String(format: "%02d", m % 60))"
}

func kmLabel(_ meters: Double) -> String {
    meters < 1000 ? "\(Int(meters)) m" : String(format: "%.1f km", meters / 1000)
}

func shortDate(_ iso: String) -> String {
    guard let date = Formats.iso(iso) else { return iso }
    return Formats.text(date, "d MMM à HH:mm", paris: false)
}

// MARK: - Erreur

struct NativeError: LocalizedError {
    let message: String
    var code: String? = nil
    var errorDescription: String? { message }
}

// MARK: - Jetons (Keychain)

struct Tokens {
    var access: String
    var refresh: String
    var expiresAt: Double // ms
    var accountId: String
}

/// Même coffre que la couche web (plugin StrasDriveSecureStore) : la session reste commune au natif et au web.
enum SharedSession {
    private static let service = "fr.strasdrive.secure"
    private static let account = "supabase-session"

    static func read() -> (access: String, refresh: String)? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess,
              let data = out as? Data,
              let obj = try? JSONSerialization.jsonObject(with: data) as? JSON else { return nil }
        let a = obj.s("access_token"), r = obj.s("refresh_token")
        return a.isEmpty || r.isEmpty ? nil : (a, r)
    }

    static func write(access: String, refresh: String) {
        guard let data = try? JSONSerialization.data(withJSONObject: ["access_token": access, "refresh_token": refresh]) else { return }
        remove()
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        SecItemAdd(item as CFDictionary, nil)
    }

    static func remove() {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
    }

    /// Date d'expiration (ms) lue dans le jeton d'accès.
    static func expiryMs(_ jwt: String) -> Double {
        let parts = jwt.split(separator: ".")
        guard parts.count >= 2 else { return 0 }
        var b64 = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b64.count % 4 != 0 { b64 += "=" }
        guard let data = Data(base64Encoded: b64),
              let obj = try? JSONSerialization.jsonObject(with: data) as? JSON else { return 0 }
        return obj.d("exp") * 1000
    }
}

enum TokenStore {
    private static let service = "fr.strasdrive.native.session"
    private static let account = "tokens"

    static func load() -> Tokens? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess,
              let data = out as? Data,
              let obj = try? JSONSerialization.jsonObject(with: data) as? JSON else { return nil }
        let access = obj.s("access"), refresh = obj.s("refresh")
        if access.isEmpty || refresh.isEmpty { return nil }
        return Tokens(access: access, refresh: refresh, expiresAt: obj.d("expiresAt"), accountId: obj.s("accountId"))
    }

    static func save(_ t: Tokens) {
        let obj: JSON = ["access": t.access, "refresh": t.refresh, "expiresAt": t.expiresAt, "accountId": t.accountId]
        guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
        clear()
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        SecItemAdd(item as CFDictionary, nil)
        SharedSession.write(access: t.access, refresh: t.refresh)
    }

    static func clear() {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
        SharedSession.remove()
    }
}

// MARK: - Clé d'installation (même rôle que 'sd-install-key' côté web)

enum InstallKey {
    static var value: String {
        let key = "sd-native-install-key"
        if let v = UserDefaults.standard.string(forKey: key), v.count == 64 { return v }
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let hex = bytes.map { String(format: "%02x", $0) }.joined()
        UserDefaults.standard.set(hex, forKey: key)
        return hex
    }
}

// MARK: - Client API

final class NativeAPI {
    static let shared = NativeAPI()
    static let base = "https://strasdrive.fr/api/public/native"
    /// Connexion propre à l'API : ni cookie ni cache, pour ne jamais rester lié à une ancienne copie du serveur.
    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: config)
    }()

    private let lock = NSLock()
    private var tokens: Tokens? = TokenStore.load()
    private var refreshing: Task<Bool, Never>?
    var onSessionExpired: (() -> Void)?
    /// Vrai pendant qu'un écran web est ouvert : le web gère alors seul le renouvellement de la session.
    var paused = false

    /// Reprend la session telle que le web l'a laissée (jetons renouvelés pendant la visite).
    func adoptSharedSession() {
        guard let shared = SharedSession.read() else { return }
        let current = currentTokens()
        if current?.access == shared.access && current?.refresh == shared.refresh { return }
        setTokens(Tokens(access: shared.access, refresh: shared.refresh,
                         expiresAt: SharedSession.expiryMs(shared.access), accountId: current?.accountId ?? ""))
    }

    var hasSession: Bool { currentTokens() != nil }

    private func setTokens(_ t: Tokens?) {
        lock.lock()
        tokens = t
        lock.unlock()
        if let t = t { TokenStore.save(t) } else { TokenStore.clear() }
    }

    private func currentTokens() -> Tokens? {
        lock.lock(); defer { lock.unlock() }
        // iOS peut lancer l'app avant le premier déverrouillage : le coffre s'ouvre un peu plus tard.
        if tokens == nil { tokens = TokenStore.load() }
        return tokens
    }

    // Connexion e-mail + mot de passe
    func login(email: String, password: String) async throws {
        let res = try await raw("POST", "/auth/login", body: ["email": email, "password": password], authorized: false)
        try store(res)
    }

    /// Retour de Google ou Apple : le code du site contre une session.
    func appLogin(code: String, verifier: String) async throws {
        try store(try await raw("POST", "/auth/app-login", body: ["code": code, "verifier": verifier], authorized: false))
    }

    func signup(_ body: JSON) async throws -> JSON {
        try await raw("POST", "/auth/signup", body: body, authorized: false)
    }

    /// Code SMS demandé ou vérifié avant la création du compte (« send » ou « verify »).
    func signupPhone(_ action: String, body: JSON) async throws -> JSON {
        try await raw("POST", "/auth/phone/\(action)", body: body, authorized: false)
    }

    func requestPasswordReset(email: String) async throws {
        _ = try await raw("POST", "/auth/recover", body: ["email": email], authorized: false)
    }

    private func store(_ res: JSON) throws {
        let access = res.s("accessToken"), refresh = res.s("refreshToken")
        if access.isEmpty || refresh.isEmpty { throw NativeError(message: "Connexion impossible, réessayez.") }
        setTokens(Tokens(access: access, refresh: refresh, expiresAt: res.d("expiresAt"), accountId: res.s("accountId")))
    }

    func signOut() {
        // Le canal temps réel est propre à chaque compte : il est fermé à la déconnexion.
        Task { @MainActor in NativeLive.shared.stop() }
        setTokens(nil)
    }

    /// Un seul renouvellement à la fois. Faux seulement si le serveur refuse vraiment la session.
    private func renewal(_ rejected: String?) -> Task<Bool, Never> {
        lock.lock(); defer { lock.unlock() }
        if let running = refreshing { return running }
        let task = Task<Bool, Never> { [weak self] in
            guard let self = self else { return true }
            defer { self.renewalDone() }
            guard let t = self.currentTokens() else { return false }
            // Déjà renouvelée entre-temps par une autre requête.
            if let rejected = rejected { if t.access != rejected { return true } }
            else if t.expiresAt - Date().timeIntervalSince1970 * 1000 > 60_000 { return true }
            do {
                let res = try await self.raw("POST", "/auth/refresh", body: ["refreshToken": t.refresh], authorized: false)
                try self.store(res)
                return true
            } catch let e as NativeError where e.code == "SESSION_EXPIRED" || e.code == "INVALID_BODY" {
                return false
            } catch {
                // Réseau indisponible : on garde la session et on réessaiera.
                return true
            }
        }
        refreshing = task
        return task
    }

    private func renewalDone() {
        lock.lock(); refreshing = nil; lock.unlock()
    }

    private func refreshIfNeeded(rejected: String? = nil) async -> Bool {
        guard let t = currentTokens() else { return false }
        if rejected == nil && t.expiresAt - Date().timeIntervalSince1970 * 1000 > 60_000 { return true }
        return await renewal(rejected).value
    }

    /// Jeton d'accès valide (renouvelé si besoin), pour les envois directs vers le stockage.
    func validAccessToken() async -> String? {
        guard currentTokens() != nil, await refreshIfNeeded() else { return nil }
        return currentTokens()?.access
    }

    /// Appel métier authentifié : /rides/active?view=rider, etc.
    @discardableResult
    func call(_ method: String, _ path: String, body: JSON? = nil) async throws -> JSON {
        if method == "POST" && AssistantConsent.asks(path) { await AssistantConsent.ensure() }
        if paused && !path.hasSuffix("/call") { throw NativeError(message: "En pause", code: "PAUSED") }
        guard currentTokens() != nil else { throw NativeError(message: "Votre session a expiré : reconnectez-vous", code: "SESSION_EXPIRED") }
        if !(await refreshIfNeeded()) { expire(); throw NativeError(message: "Votre session a expiré : reconnectez-vous", code: "SESSION_EXPIRED") }
        let used = currentTokens()?.access
        do {
            let result = try await raw(method, path, body: body, authorized: true)
            Saved.publish(method, path, body, result)
            return result
        } catch let e as NativeError where e.code == "SESSION_EXPIRED" {
            if await refreshIfNeeded(rejected: used ?? "") {
                do {
                    let result = try await raw(method, path, body: body, authorized: true)
                    Saved.publish(method, path, body, result)
                    return result
                }
                catch let e2 as NativeError where e2.code == "SESSION_EXPIRED" {
                    // Le renouvellement n'a pas été refusé : panne passagère, on reste connecté.
                    throw NativeError(message: "Connexion indisponible. Réessayez.", code: "OFFLINE")
                }
            }
            expire()
            throw e
        }
    }

    private func expire() {
        setTokens(nil)
        DispatchQueue.main.async { self.onSessionExpired?() }
    }

    private func raw(_ method: String, _ path: String, body: JSON?, authorized: Bool) async throws -> JSON {
        guard let url = URL(string: NativeAPI.base + path) else { throw NativeError(message: "Adresse invalide") }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = 25
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if authorized, let t = currentTokens() { req.setValue("Bearer \(t.access)", forHTTPHeaderField: "Authorization") }
        if method != "GET" {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body ?? [:])
        }
        var data = Data()
        var response: URLResponse = URLResponse()
        do {
            (data, response) = try await NativeAPI.session.data(for: req, delegate: nil)
        } catch {
            // Écran fermé pendant la requête : ce n'est pas une panne de réseau.
            let cancelled = error is CancellationError || (error as? URLError)?.code == .cancelled
            throw NativeError(message: "Connexion indisponible. Vérifiez votre réseau.", code: cancelled ? "CANCELLED" : "OFFLINE")
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        var parsed: JSON = [:]
        if let obj = try? JSONSerialization.jsonObject(with: data) {
            if let d = obj as? JSON { parsed = d } else if let arr = obj as? [Any] { parsed = ["items": arr] }
        }
        if status >= 200 && status < 300 { return parsed }
        // Quelle copie du serveur a refusé : version, déploiement et centre Cloudflare.
        if let http = response as? HTTPURLResponse {
            let from = ["x-strasdrive-api", "x-deployment-id", "cf-ray"].map { http.value(forHTTPHeaderField: $0) ?? "absent" }.joined(separator: " | ")
            AppLog.log("refus \(status) : \(method) \(path.split(separator: "?").first ?? "") [\(from)]")
        }
        // Panne du serveur (et non un refus normal).
        if status >= 500, !path.hasPrefix("/app-logs") { AppLog.log("serveur \(status) : \(method) \(path.split(separator: "?").first ?? "")", level: "error") }
        throw NativeError(message: parsed.s("error", "Une erreur est survenue"), code: parsed.has("code") ? parsed.s("code") : nil)
    }
}

// MARK: - Session

@MainActor
final class Session: ObservableObject {
    enum Phase { case loading, signedOut, signedIn }
    @Published var phase: Phase = .loading {
        // Déconnexion : l'accueil chauffeur s'arrête, sinon il continuait avec le compte suivant.
        didSet { if phase == .signedOut { DriverModel.current?.shutdown() } }
    }
    @Published var user: JSON = [:] { didSet { NativeLocation.demo = user.b("demo") && !user.b("canDrive") } }
    static weak var current: Session?
    @Published var driverMode: Bool = UserDefaults.standard.bool(forKey: "sd-native-driver-mode")
    @Published var live: JSON = [:]

    var role: String { user.s("role", "rider") }
    var canDrive: Bool { user.b("canDrive") }
    var isAdmin: Bool { role == "admin" }
    var name: String { user.s("name") }
    var balance: Double { user.o("wallet").d("balance") }

    private var savedObserver: NSObjectProtocol?

    init() {
        Self.current = self
        AppLog.shared.start()
        // Nom, téléphone ou photo changés : visibles partout tout de suite.
        savedObserver = NotificationCenter.default.addObserver(forName: .strasDriveSaved, object: nil, queue: .main) { [weak self] note in
            guard let saved = note.object as? Saved, saved.touches(["/users/me/avatar", "/users/me?"]) || saved.path == "/users/me" else { return }
            Task { @MainActor in await self?.refreshUser() }
        }
        VolumeCombo.shared.start()
        NativeAPI.shared.onSessionExpired = { [weak self] in
            Task { @MainActor in self?.phase = .signedOut; self?.user = [:] }
        }
    }

    func bootstrap() async {
        guard NativeAPI.shared.hasSession else { phase = .signedOut; return }
        await refreshUser()
    }

    func refreshUser() async {
        do {
            let res = try await NativeAPI.shared.call("GET", "/users/me")
            user = res.o("user")
            phase = .signedIn
            if !canDrive && driverMode { setDriverMode(false) }
        } catch let e as NativeError {
            if e.code == "SESSION_EXPIRED" { phase = .signedOut }
            else if phase == .loading { phase = NativeAPI.shared.hasSession ? .signedIn : .signedOut }
        } catch {
            if phase == .loading { phase = NativeAPI.shared.hasSession ? .signedIn : .signedOut }
        }
    }

    func login(email: String, password: String) async throws {
        try await NativeAPI.shared.login(email: email.trimmingCharacters(in: .whitespaces), password: password)
        try await entered()
    }

    func login(code: String, verifier: String) async throws {
        try await NativeAPI.shared.appLogin(code: code, verifier: verifier)
        try await entered()
    }

    private func entered() async throws {
        await refreshUser()
        if phase != .signedIn { throw NativeError(message: "Connexion impossible, réessayez.") }
        if canDrive && role != "admin" { setDriverMode(true) } else { setDriverMode(false) }
    }

    func signOut() {
        NativeAPI.shared.signOut()
        Task { @MainActor in showRiderIsland(nil) }
        user = [:]
        phase = .signedOut
    }

    func setDriverMode(_ on: Bool) {
        driverMode = on && canDrive
        UserDefaults.standard.set(driverMode, forKey: "sd-native-driver-mode")
    }
}

// MARK: - Thème

enum Theme {
    /// Espace chauffeur ou client : même palette partout, noir et blanc.
    /// Le vert (validé, paiement, départ), le rouge (refus, arrivée) et l'orange (retard, attention) sont les seules
    /// couleurs. Le doré est réservé au logo, à l'itinéraire sur la carte et au badge Gold.
    static var driver = false

    private static func rgb(_ hex: UInt32, _ alpha: Double = 1) -> Color {
        Color(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255, opacity: alpha)
    }
    static let accent = Color.white
    static let accentSoft = Color.white.opacity(0.08)
    static let bg = rgb(0x000000)
    static let card = rgb(0x141416)
    static let raised = rgb(0x1A1A1D)
    static let line = Color.white.opacity(0.10)
    static let text = Color.white
    static let muted = rgb(0xA4A9B4)
    static let tabBar = UIColor(red: 20 / 255, green: 20 / 255, blue: 22 / 255, alpha: 1)
    static let danger = rgb(0xFF5C5C)
    static let ok = rgb(0x3FBF87)
    static let warning = rgb(0xE9A23B)
    /// Couleur du moyen de paiement : espèces en vert, carte en bleu (icône et attente payante).
    static let cardBlue = rgb(0x20C6FF)
    static func payment(cash: Bool) -> Color { cash ? ok : cardBlue }

    /// Barres d'onglets et de navigation aux couleurs du site.
    static func applyAppearance() {
        let tab = UITabBarAppearance()
        tab.configureWithOpaqueBackground()
        tab.backgroundColor = tabBar
        tab.shadowColor = UIColor.white.withAlphaComponent(0.08)
        let selected = UIColor.white
        let idle = UIColor(red: 164 / 255, green: 169 / 255, blue: 180 / 255, alpha: 1)
        for item in [tab.stackedLayoutAppearance, tab.inlineLayoutAppearance, tab.compactInlineLayoutAppearance] {
            item.normal.iconColor = idle
            item.normal.titleTextAttributes = [.foregroundColor: idle, .font: UIFont.systemFont(ofSize: 11, weight: .semibold)]
            item.selected.iconColor = selected
            item.selected.titleTextAttributes = [.foregroundColor: selected, .font: UIFont.systemFont(ofSize: 11, weight: .semibold)]
        }
        UITabBar.appearance().standardAppearance = tab
        UITabBar.appearance().scrollEdgeAppearance = tab
        let nav = UINavigationBarAppearance()
        nav.configureWithTransparentBackground()
        nav.backgroundColor = UIColor(bg)
        nav.titleTextAttributes = [.foregroundColor: UIColor(text), .font: UIFont.systemFont(ofSize: 17, weight: .bold)]
        nav.largeTitleTextAttributes = [.foregroundColor: UIColor(text), .font: UIFont.systemFont(ofSize: 30, weight: .bold)]
        UINavigationBar.appearance().standardAppearance = nav
        UINavigationBar.appearance().scrollEdgeAppearance = nav
        UINavigationBar.appearance().tintColor = UIColor.white
    }
}

/// Bouton « pilule » du site : blanc plein, ou contour discret.
/// Son du site au toucher. Les boutons qui ont leur propre son (accepter, refuser, en ligne, X) gardent « PlainButtonStyle ».
struct TapStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.75 : 1)
            .animation(.easeOut(duration: configuration.isPressed ? 0.05 : 0.18), value: configuration.isPressed)
            .tapSound(configuration.isPressed)
    }
}

extension View {
    func tapSound(_ pressed: Bool) -> some View {
        onChange(of: pressed) { if $0 { NativeSound.play("ui-click") } }
    }
}

struct GoldButtonStyle: ButtonStyle {
    var filled: Bool = true
    var danger: Bool = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 16, weight: .semibold))
            .foregroundColor(filled ? (danger ? .white : .black) : (danger ? Theme.danger : Theme.text))
            .frame(maxWidth: .infinity, minHeight: 48)
            .padding(.horizontal, 18)
            .background(filled ? (danger ? Theme.danger : Theme.accent) : (danger ? Theme.danger.opacity(0.12) : Theme.raised))
            .overlay(Capsule().stroke(filled || danger ? Color.clear : Theme.line, lineWidth: 1))
            .clipShape(Capsule())
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .animation(.easeOut(duration: configuration.isPressed ? 0.05 : 0.18), value: configuration.isPressed)
            .tapSound(configuration.isPressed)
    }
}

struct Card<Content: View>: View {
    let content: Content
    init(@ViewBuilder _ content: () -> Content) { self.content = content() }
    var body: some View {
        content
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card)
            .clipShape(RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(Theme.line, lineWidth: 1))
    }
}

struct Field: View {
    let title: String
    @Binding var text: String
    var secure = false
    var keyboard: UIKeyboardType = .default
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.system(size: 13.5, weight: .semibold)).foregroundColor(Theme.muted)
            Group {
                if secure { SecureField("", text: $text) }
                else { TextField("", text: $text).keyboardType(keyboard).autocapitalization(keyboard == .emailAddress ? .none : .sentences).disableAutocorrection(keyboard == .emailAddress) }
            }
            .font(.system(size: 15.2))
            .foregroundColor(Theme.text)
            .padding(.horizontal, 16)
            .frame(minHeight: 48)
            .background(Theme.raised)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line, lineWidth: 1.5))
        }
    }
}

/// Message d'erreur : carte douce, première phrase en gras, le reste en gris.
struct ErrorText: View {
    let message: String
    private var parts: (String, String) {
        let text = message.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let cut = text.range(of: "(?<=[.!?]) +(?=[A-ZÀ-Ý])", options: .regularExpression) else {
            return (text.hasSuffix(".") ? String(text.dropLast()) : text, "")
        }
        let first = String(text[..<cut.lowerBound])
        return (first.hasSuffix(".") ? String(first.dropLast()) : first, String(text[cut.upperBound...]))
    }
    var body: some View {
        if message.isEmpty { EmptyView() } else {
            HStack(spacing: 12) {
                Image(systemName: "exclamationmark.circle").font(.system(size: 20, weight: .medium)).foregroundColor(Color(sd: 0xFF6B6B))
                VStack(alignment: .leading, spacing: 2) {
                    Text(parts.0).font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                    if !parts.1.isEmpty { Text(parts.1).font(.system(size: 13.5)).foregroundColor(Color(sd: 0xB3A4A5)) }
                }.fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 15).padding(.vertical, 13).frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 18).fill(Color(sd: 0x1C1516)))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x4A2A2C), lineWidth: 1))
            .accessibilityElement(children: .combine)
            .transition(.opacity)
        }
    }
}

struct Row: View {
    let title: String
    var value: String = ""
    var body: some View {
        HStack {
            Text(title).foregroundColor(Theme.muted)
            Spacer()
            Text(value).foregroundColor(.white).multilineTextAlignment(.trailing)
        }.font(.system(size: 15))
    }
}

/// Bouton X rond, le même sur toutes les pages : ferme ou revient en arrière.
/// Dessin du X, le même partout dans l'app.
struct CloseMark: View {
    var body: some View {
        Image(systemName: "xmark").font(.system(size: 16, weight: .semibold)).foregroundColor(.white)
            .frame(width: 44, height: 44).background(Circle().fill(Theme.raised)).overlay(Circle().stroke(Theme.line, lineWidth: 1))
    }
}

extension View {
    /// Barre de titre des fenêtres : le X de l'app au lieu de celui d'iOS.
    func sheetBar<Leading: View>(_ title: String, close: @escaping () -> Void, @ViewBuilder leading: () -> Leading) -> some View {
        let lead = leading()
        return navigationBarTitle("", displayMode: .inline).navigationBarHidden(true)
            .safeAreaInset(edge: .top, spacing: 0) {
                HStack(spacing: 12) {
                    Text(title).font(.system(size: 20, weight: .bold)).foregroundColor(.white).lineLimit(2).minimumScaleFactor(0.75)
                    Spacer(minLength: 0)
                    lead
                    CloseX(close)
                }.padding(.horizontal, 16).padding(.top, 12).padding(.bottom, 10).background(Theme.bg.ignoresSafeArea(edges: .top))
            }
    }
    func sheetBar(_ title: String, close: @escaping () -> Void) -> some View { sheetBar(title, close: close) { EmptyView() } }
}

struct CloseX: View {
    let action: () -> Void
    init(_ action: @escaping () -> Void) { self.action = action }
    var body: some View {
        Button { NativeSound.play("offer-dismissed"); action() } label: { CloseMark()
        }.buttonStyle(PlainButtonStyle()).accessibilityLabel("Fermer")
    }
}

/// Titre et X sur la même ligne, collés sous la barre d'état.
struct PageHeader: View {
    let title: String
    var close: (() -> Void)?
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Text(title).font(.system(size: 28, weight: .bold)).foregroundColor(.white).lineLimit(2).minimumScaleFactor(0.75)
            Spacer(minLength: 0)
            if let close = close { CloseX(close) }
        }
        .frame(minHeight: 44).padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 10)
    }
}

/// Page : le titre et le X restent en haut, seul le contenu défile. Le X apparaît dès que la page a été ouverte depuis une autre.
struct Screen<Content: View>: View {
    let title: String
    let onClose: (() -> Void)?
    let content: Content
    @Environment(\.presentationMode) private var presentation
    init(_ title: String, onClose: (() -> Void)? = nil, @ViewBuilder _ content: () -> Content) { self.title = title; self.onClose = onClose; self.content = content() }

    private var close: (() -> Void)? {
        if let onClose = onClose { return onClose }
        return presentation.wrappedValue.isPresented ? { presentation.wrappedValue.dismiss() } : nil
    }

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(spacing: 0) {
                PageHeader(title: title, close: close)
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) { content }.padding(.horizontal, 16).padding(.top, 4).padding(.bottom, 16)
                }
            }
        }
        .navigationBarHidden(true)
        // Glisser depuis le bord gauche revient aussi en arrière, comme avec la barre d'Apple.
        .simultaneousGesture(DragGesture(minimumDistance: 25).onEnded { g in
            if g.startLocation.x < 28, g.translation.width > 80, abs(g.translation.height) < 60 { close?() }
        })
    }
}

/// Conditions, confidentialité, mentions, documents : dans une fenêtre de l'app (titre et X), jamais dans le navigateur.
struct SafariView: View {
    let url: URL
    @Environment(\.presentationMode) private var presentation
    @State private var ready = false

    private var title: String {
        guard url.host == "strasdrive.fr" else { return "Document" }
        return ["/terms": "Conditions d’utilisation", "/privacy": "Confidentialité", "/mentions-legales": "Mentions légales", "/contact": "Nous contacter"][url.path] ?? "StrasDrive"
    }

    var body: some View {
        VStack(spacing: 0) {
            PageHeader(title: title) { presentation.wrappedValue.dismiss() }.padding(.top, 8)
            ZStack {
                AppPageWeb(url: url) { ready = true }
                if !ready { Color.black; ProgressView().tint(.white) }
            }
        }
        .background(Color.black.ignoresSafeArea())
        .preferredColorScheme(.dark)
    }
}

enum AppPage {
    /// Ouvre une page par-dessus l'écran en cours, depuis n'importe où dans l'app.
    static func open(_ link: String) {
        guard let url = URL(string: link) else { return }
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { UIApplication.shared.open(url); return }
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
        guard var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        top.present(UIHostingController(rootView: SafariView(url: url)), animated: true)
    }
}

private struct AppPageWeb: UIViewRepresentable {
    let url: URL
    let onReady: () -> Void
    func makeCoordinator() -> Coordinator { Coordinator(onReady) }
    func makeUIView(context: Context) -> WKWebView {
        let web = WKWebView(frame: .zero)
        web.isOpaque = false; web.backgroundColor = .black; web.scrollView.backgroundColor = .black
        web.navigationDelegate = context.coordinator
        web.load(URLRequest(url: Coordinator.appURL(url) ?? url))
        return web
    }
    func updateUIView(_ web: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate {
        private let onReady: () -> Void
        init(_ onReady: @escaping () -> Void) { self.onReady = onReady }

        /// Nos pages s'affichent sans le menu du site grâce à « ?app=1 » ; nil si rien à changer.
        static func appURL(_ url: URL) -> URL? {
            guard url.host == "strasdrive.fr", var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
            var items = parts.queryItems ?? []
            if items.contains(where: { $0.name == "app" }) { return nil }
            items.append(URLQueryItem(name: "app", value: "1")); parts.queryItems = items
            return parts.url
        }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, action.targetFrame?.isMainFrame ?? true else { decisionHandler(.allow); return }
            if !["http", "https", "about", "data", "blob"].contains(url.scheme?.lowercased() ?? "") { UIApplication.shared.open(url); decisionHandler(.cancel); return }
            if action.targetFrame == nil { webView.load(URLRequest(url: Self.appURL(url) ?? url)); decisionHandler(.cancel); return }
            if action.navigationType == .linkActivated, let next = Self.appURL(url) { webView.load(URLRequest(url: next)); decisionHandler(.cancel); return }
            decisionHandler(.allow)
        }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { onReady() }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { onReady() }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            onReady()
            if (error as NSError).code == NSURLErrorCancelled { return }
            webView.loadHTMLString("<meta name=viewport content='width=device-width'><body style='background:#000;color:#a4a9b4;font:16px -apple-system;text-align:center;padding:40px 24px'>Connexion impossible. Vérifiez votre réseau, fermez cette fenêtre puis réessayez.", baseURL: nil)
        }
    }
}

struct WebPage: Identifiable { let id = UUID(); let url: URL }

// MARK: - Localisation (position, signaux anti-fraude)

final class NativeLocation: NSObject, ObservableObject, CLLocationManagerDelegate {
    static let shared = NativeLocation()
    private let manager = CLLocationManager()
    @Published var last: CLLocation?
    /// Dernière position reçue en direct. iOS commence souvent par rendre un ancien endroit gardé en mémoire : il sert à
    /// centrer la carte (`last`), jamais à dire au serveur où est le chauffeur.
    private(set) var live: CLLocation?
    @Published var simulated = false
    static var demo = false
    var onFix: ((CLLocation) -> Void)?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 5
        manager.pausesLocationUpdatesAutomatically = false
    }

    func start(background: Bool) {
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
        if background {
            let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
            if modes.contains("location") {
                manager.allowsBackgroundLocationUpdates = true
                manager.showsBackgroundLocationIndicator = true
                if manager.authorizationStatus == .authorizedWhenInUse { manager.requestAlwaysAuthorization() }
            }
        }
        manager.startUpdatingLocation()
    }

    /// Localisation autorisée « Toujours » : indispensable pour être en ligne (position envoyée même appli en arrière-plan).
    var alwaysAllowed: Bool { manager.authorizationStatus == .authorizedAlways }

    /// Demande « Toujours » si besoin et attend la réponse de l'utilisateur (jusqu'à 20 s).
    func ensureAlways() async -> Bool {
        if alwaysAllowed { return true }
        await MainActor.run { start(background: true) }
        for _ in 0..<40 {
            try? await Task.sleep(nanoseconds: 500_000_000)
            let status = manager.authorizationStatus
            if status == .authorizedAlways { return true }
            if status == .denied || status == .restricted { return false }
        }
        return alwaysAllowed
    }

    /// Position GPS toute fraîche (passage en ligne) : relance la localisation et attend une mesure récente, 12 s au plus.
    func freshFix() async -> CLLocation? {
        await MainActor.run {
            live = nil
            manager.stopUpdatingLocation()
            manager.startUpdatingLocation()
        }
        for _ in 0..<48 {
            if let fix = await MainActor.run(body: { self.live }) { return fix }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
        return nil
    }

    /// Où se trouve vraiment le téléphone, pour le départ d'une course : une mesure de moins de 20 s, jamais un ancien endroit.
    func here() async -> CLLocation? {
        // Compte de démonstration d'Apple : le testeur commande depuis Strasbourg, où qu'il soit.
        if NativeLocation.demo { return CLLocation(coordinate: CLLocationCoordinate2D(latitude: 48.5833, longitude: 7.7458), altitude: 0, horizontalAccuracy: 10, verticalAccuracy: 10, timestamp: Date()) }
        if let fix = await MainActor.run(body: { self.live }), abs(fix.timestamp.timeIntervalSinceNow) < 20 { return fix }
        return await freshFix()
    }

    func stop() {
        live = nil
        manager.stopUpdatingLocation()
        if manager.allowsBackgroundLocationUpdates { manager.allowsBackgroundLocationUpdates = false }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last else { return }
        DispatchQueue.main.async {
            self.last = loc
            if #available(iOS 15.0, *) { self.simulated = loc.sourceInformation?.isSimulatedBySoftware ?? false }
            guard loc.horizontalAccuracy >= 0, abs(loc.timestamp.timeIntervalSinceNow) < 15 else { return }
            self.live = loc
            self.onFix?(loc)
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways {
            manager.startUpdatingLocation()
        }
    }

    /// Mêmes signaux que le plugin StrasDriveSecurity côté web.
    func securitySignals() -> JSON {
        #if targetEnvironment(simulator)
        let emulator = true, jailbroken = false
        #else
        let emulator = false
        let jailbroken = ["/Applications/Cydia.app", "/Library/MobileSubstrate/MobileSubstrate.dylib", "/usr/sbin/sshd", "/private/var/lib/apt"]
            .contains { FileManager.default.fileExists(atPath: $0) }
        #endif
        let settings = CFNetworkCopySystemProxySettings()?.takeRetainedValue() as? [String: Any]
        let interfaces = settings?["__SCOPED__"] as? [String: Any]
        let vpn = interfaces?.keys.contains { $0.range(of: "^(tun|tap|ppp|ipsec)[0-9]+$", options: .regularExpression) != nil } ?? false
        return ["jailbroken": jailbroken, "emulator": emulator, "vpn": vpn, "simulatedLocation": simulated]
    }
}

// MARK: - Recherche d'adresse

struct Place: Identifiable, Hashable {
    var id: String { "\(lat),\(lng),\(address)" }
    let name: String
    let address: String
    let lat: Double
    let lng: Double

    init(_ j: JSON) {
        name = j.s("name"); address = j.s("address"); lat = j.d("lat"); lng = j.d("lng")
    }
    init(name: String, address: String, lat: Double, lng: Double) {
        self.name = name; self.address = address; self.lat = lat; self.lng = lng
    }
    var payload: JSON { ["address": address.isEmpty ? name : address, "lat": lat, "lng": lng] }
}

struct PlaceSearchView: View {
    let title: String
    let onPick: (Place) -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var query = ""
    @State private var results: [Place] = []
    @State private var searching = false
    @State private var task: Task<Void, Never>?

    var body: some View {
        NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                VStack(spacing: 12) {
                    TextField("Rechercher une adresse", text: $query)
                        .foregroundColor(.white).padding(14).background(Theme.card)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .onChange(of: query) { _ in schedule() }
                    if let here = NativeLocation.shared.last {
                        Button { pickCurrent(here) } label: {
                            Label("Ma position actuelle", systemImage: "location.fill")
                        }.buttonStyle(GoldButtonStyle(filled: false))
                    }
                    if searching { ProgressView().padding(.top, 20) }
                    ScrollView {
                        VStack(spacing: 0) {
                            ForEach(results) { p in
                                Button {
                                    onPick(p); presentation.wrappedValue.dismiss()
                                } label: {
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(p.name).foregroundColor(.white).font(.system(size: 16, weight: .semibold))
                                        Text(p.address).foregroundColor(Theme.muted).font(.system(size: 13))
                                    }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 12)
                                }
                                Divider().background(Theme.line)
                            }
                        }
                    }
                }.padding(16)
            }
            .sheetBar(title) { presentation.wrappedValue.dismiss() }
        }
        .accentColor(Theme.accent)
    }

    private func schedule() {
        task?.cancel()
        let q = query.trimmingCharacters(in: .whitespaces)
        if q.count < 2 { results = []; return }
        task = Task {
            try? await Task.sleep(nanoseconds: 350_000_000)
            if Task.isCancelled { return }
            await MainActor.run { searching = true }
            let enc = q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? q
            let res = try? await NativeAPI.shared.call("GET", "/geo/search?q=\(enc)")
            if Task.isCancelled { return }
            await MainActor.run {
                results = (res?.a("results") ?? []).map(Place.init)
                searching = false
            }
        }
    }

    private func pickCurrent(_ loc: CLLocation) {
        Task {
            let path = "/geo/search?reverse=1&lat=\(loc.coordinate.latitude)&lng=\(loc.coordinate.longitude)"
            let res = try? await NativeAPI.shared.call("GET", path)
            let first = res?.a("results").first.map(Place.init)
            let place = first ?? Place(name: "Ma position", address: "Ma position", lat: loc.coordinate.latitude, lng: loc.coordinate.longitude)
            await MainActor.run { onPick(place); presentation.wrappedValue.dismiss() }
        }
    }
}


// MARK: - Barre d'onglets identique au site

struct WebTab {
    let title: String
    let icon: String
}

/// Onglets du site : icônes fines, libellé dessous, trait doré au-dessus de l'onglet actif.
struct WebTabHost: View {
    let tabs: [WebTab]
    let pages: [AnyView]
    @State private var selected = 0
    @State private var visited: Set<Int> = [0]

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                ForEach(0..<pages.count, id: \.self) { i in
                    if visited.contains(i) {
                        pages[i].opacity(selected == i ? 1 : 0).allowsHitTesting(selected == i).zIndex(selected == i ? 1 : 0)
                    }
                }
            }
            HStack(spacing: 0) {
                ForEach(0..<tabs.count, id: \.self) { i in
                    Button {
                        visited.insert(i); selected = i
                    } label: {
                        VStack(spacing: 4) {
                            Rectangle().fill(selected == i ? Theme.accent : Color.clear).frame(width: 22, height: 3).clipShape(Capsule())
                            Image(systemName: tabs[i].icon).font(.system(size: 20, weight: .regular)).frame(height: 24)
                            Text(tabs[i].title).font(.system(size: 11, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                        }
                        .foregroundColor(selected == i ? Theme.accent : Color(white: 0.62))
                        .frame(maxWidth: .infinity)
                    }
                }
            }
            .padding(.top, 2).padding(.bottom, 4)
            .background(Color(Theme.tabBar).ignoresSafeArea(edges: .bottom))
            .overlay(Rectangle().fill(Theme.line).frame(height: 1), alignment: .top)
        }
    }
}

struct SheetID: Identifiable { let id: String }

// MARK: - Journal de l'app (comportement + crashs), envoyé au serveur toutes les 5 s

/// Toutes les étapes importantes de l'app sont notées ici. Les lignes sont gardées dans un fichier
/// (elles survivent à un crash) et envoyées au serveur par petits paquets espacés, erreurs et crashs seulement (POST /app-logs).
/// Un crash est noté au moment où il arrive, puis envoyé au redémarrage suivant.
/// Tout son état passe par `queue`.
final class AppLog: @unchecked Sendable {
    static let shared = AppLog()

    private let queue = DispatchQueue(label: "fr.strasdrive.applog")
    private var buffer: [[String: Any]] = []
    /// Historique local (les 1500 dernières lignes), visible dans l'app même après envoi au serveur.
    private var recent: [[String: Any]] = []
    private var started = false
    private var sending = false
    private var inFlight = 0
    private var lastSent = Date.distantPast
    /// Seules les erreurs et les crashs partent au serveur : au plus 200 problèmes différents, chacun avec son compteur.
    private let maxLines = 200
    private var nextSend = Date.distantFuture
    private var failures = 0
    static let sendable: Set<String> = ["error", "crash"]
    private let session = UUID().uuidString
    private static let crashFile: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("strasdrive-crash.txt")
    }()
    private static let pendingFile: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return dir.appendingPathComponent("strasdrive-logs.json")
    }()

    /// Note une ligne (aussi visible dans la console Xcode avec le préfixe [StrasDrive]).
    static func log(_ message: String, level: String = "info", file: String = #fileID, line: Int = #line) {
        print("[StrasDrive] \(message)")
        shared.add(level: level, message: message, origin: "\(file):\(line)")
    }

    /// Copie de l'historique local (pour l'écran « Journal de l'app »).
    func history() -> [[String: Any]] { queue.sync { recent } }

    func start() {
        queue.async {
            guard !self.started else { return }
            self.started = true
            // Lignes pas encore envoyées lors de la dernière ouverture.
            if let data = try? Data(contentsOf: Self.pendingFile),
               let old = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
                self.buffer = old.filter { Self.sendable.contains($0["level"] as? String ?? "") } + self.buffer
            }
            // Crash de la dernière ouverture.
            if let crash = try? String(contentsOf: Self.crashFile, encoding: .utf8), !crash.isEmpty {
                let e = self.entry(level: "crash", message: crash, origin: "lancement précédent")
                self.buffer.append(e)
                self.recent.append(e)
                try? FileManager.default.removeItem(at: Self.crashFile)
            }
            self.recent.append(self.entry(level: "info", message: "Ouverture de l'app (\(Self.appVersion), iOS \(UIDevice.current.systemVersion), \(Self.model))", origin: "AppLog"))
            self.persist(); self.plan()
            DispatchQueue.main.async { Self.installCrashHandlers() }
            self.scheduleFlush()
        }
    }

    private func entry(level: String, message: String, origin: String) -> [String: Any] {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return ["at": f.string(from: Date()), "level": level, "message": String(message.prefix(4000)), "origin": origin, "count": 1]
    }

    private func add(level: String, message: String, origin: String) {
        queue.async {
            let e = self.entry(level: level, message: message, origin: origin)
            self.recent.append(e)
            if self.recent.count > 1500 { self.recent.removeFirst(self.recent.count - 1500) }
            guard Self.sendable.contains(level) else { return }
            // La même erreur au même endroit : on augmente son compteur (sauf dans le paquet en cours d'envoi).
            let from = self.inFlight
            if let i = self.buffer.indices.first(where: { $0 >= from && self.buffer[$0]["message"] as? String == e["message"] as? String && self.buffer[$0]["origin"] as? String == origin }) {
                self.buffer[i]["count"] = ((self.buffer[i]["count"] as? Int) ?? 1) + 1
            } else if self.buffer.count < self.maxLines { self.buffer.append(e) }
            self.persist(); self.plan()
        }
    }

    private func persist() {
        if let data = try? JSONSerialization.data(withJSONObject: buffer) { try? data.write(to: Self.pendingFile, options: .atomic) }
    }

    private func scheduleFlush() {
        queue.asyncAfter(deadline: .now() + 15) { [weak self] in
            guard let self = self else { return }
            if Date() >= self.nextSend { self.flush() }
            self.scheduleFlush()
        }
    }

    /// Premier envoi entre 10 et 90 s, puis au plus un tous les quarts d'heure ; moment tiré au hasard pour ne pas saturer le site.
    private func plan(after: TimeInterval = 0) {
        guard !buffer.isEmpty, nextSend == .distantFuture else { return }
        nextSend = Date().addingTimeInterval(max(after, lastSent.addingTimeInterval(900).timeIntervalSinceNow) + Double.random(in: 10...90))
    }

    private func flush() {
        guard !sending, !buffer.isEmpty, NativeAPI.shared.hasSession else { return }
        sending = true; nextSend = .distantFuture; lastSent = Date()
        let batch = Array(buffer.prefix(40))
        inFlight = batch.count
        let body: JSON = ["source": "iphone", "session": session, "app": Self.appVersion, "device": Self.model,
                          "os": UIDevice.current.systemVersion, "entries": batch]
        Task {
            let ok = (try? await NativeAPI.shared.call("POST", "/app-logs", body: body)) != nil
            self.queue.async {
                if ok {
                    self.buffer.removeFirst(min(batch.count, self.buffer.count))
                    self.persist()
                }
                self.failures = ok ? 0 : self.failures + 1
                self.inFlight = 0; self.sending = false
                self.plan(after: ok ? 0 : 900 * pow(2, Double(min(self.failures, 5) - 1)))
            }
        }
    }

    static var appVersion: String {
        let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
        let b = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "?"
        return "\(v) (\(b))"
    }

    static var model: String {
        var info = utsname(); uname(&info)
        return withUnsafePointer(to: &info.machine) { $0.withMemoryRebound(to: CChar.self, capacity: 1) { String(cString: $0) } }
    }

    // Crash : on écrit tout de suite la raison et la pile d'appels dans un fichier (envoyé au prochain lancement).
    private static func writeCrash(_ text: String) {
        try? text.write(to: crashFile, atomically: true, encoding: .utf8)
        if let data = try? JSONSerialization.data(withJSONObject: shared.buffer) { try? data.write(to: pendingFile) }
    }

    private static var previousExceptionHandler: (@convention(c) (NSException) -> Void)?

    private static func installCrashHandlers() {
        previousExceptionHandler = NSGetUncaughtExceptionHandler()
        NSSetUncaughtExceptionHandler { exception in
            let text = "Exception : \(exception.name.rawValue)\nRaison : \(exception.reason ?? "-")\n"
                + exception.callStackSymbols.prefix(40).joined(separator: "\n")
            AppLog.writeCrash(text)
            AppLog.previousExceptionHandler?(exception)
        }
        for sig in [SIGABRT, SIGILL, SIGSEGV, SIGFPE, SIGBUS, SIGTRAP] {
            signal(sig) { code in
                let names: [Int32: String] = [SIGABRT: "SIGABRT", SIGILL: "SIGILL", SIGSEGV: "SIGSEGV",
                                              SIGFPE: "SIGFPE", SIGBUS: "SIGBUS", SIGTRAP: "SIGTRAP (erreur Swift)"]
                let text = "Crash signal \(names[code] ?? "\(code)")\n" + Thread.callStackSymbols.prefix(40).joined(separator: "\n")
                AppLog.writeCrash(text)
                signal(code, SIG_DFL)
                raise(code)
            }
        }
    }
}

/// Un changement enregistré sur un écran est annoncé à tous les autres : les onglets restent ouverts en mémoire,
/// ils ne se relisent donc pas tout seuls (même règle que publishRefresh sur le site).
struct Saved {
    let path: String
    let result: JSON

    private static let fleetReads: Set<String> = ["view", "member", "docs", "owner", "report", ""]
    static func publish(_ method: String, _ path: String, _ body: JSON?, _ result: JSON) {
        guard method != "GET" else { return }
        // L'espace flotte lit aussi avec POST : seules ses vraies actions comptent.
        if path == "/fleet", fleetReads.contains(body?.s("action") ?? "") { return }
        if path == "/drivers/me/gold/account", body?.s("action") == "refresh" { return }
        DispatchQueue.main.async { NotificationCenter.default.post(name: .strasDriveSaved, object: Saved(path: path, result: result)) }
    }
    /// « /rides/ » ne compte que pour une course acceptée, terminée ou annulée, pas pour chaque message ou refus.
    func touches(_ prefixes: [String]) -> Bool {
        prefixes.contains { path.hasPrefix($0) && ($0 != "/rides/" || ["/accept", "/complete", "/cancel"].contains { path.hasSuffix($0) }) }
    }
}

extension View {
    /// Relit l'écran quand un autre écran vient d'enregistrer un changement qui le concerne.
    func onSaved(_ prefixes: String..., perform action: @escaping (Saved) -> Void) -> some View {
        onReceive(NotificationCenter.default.publisher(for: .strasDriveSaved)) { note in
            if let saved = note.object as? Saved, saved.touches(prefixes) { action(saved) }
        }
    }
}

extension Notification.Name {
    static let strasDriveRideEnded = Notification.Name("strasDriveRideEnded")
    static let strasDriveSaved = Notification.Name("strasDriveSaved")
    static let strasDriveTip = Notification.Name("strasDriveTip")
}

// MARK: - Combinaison secrète des boutons de volume → journal de l'app

/// Volume + ×3, volume − ×2, volume + ×1, puis les deux boutons ensemble : ouvre « Journal de l'app » depuis n'importe quel écran.
/// iOS ne voit un appui que si le volume change : ne pas être déjà au maximum ou au minimum.
final class VolumeCombo: NSObject {
    static let shared = VolumeCombo()
    private var observation: NSKeyValueObservation?
    private var last: Float = -1
    private var presses: [(up: Bool, at: Date)] = []
    private let pattern: [Bool] = [true, true, true, false, false, true]

    private var started = false

    func start() {
        guard !started else { return }
        started = true
        AppAudio.queue.async {
            let audio = AVAudioSession.sharedInstance()
            // Catégorie « ambiante, mélangée » : n'interrompt ni la musique ni la voix du guidage.
            if audio.category == .soloAmbient { try? audio.setCategory(.ambient, options: [.mixWithOthers]) }
            try? audio.setActive(true, options: [])
            let volume = audio.outputVolume
            DispatchQueue.main.async { self.listen(volume) }
        }
        // Le guidage (voix) peut désactiver la session audio : on la réactive au retour dans l'app.
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            AppAudio.queue.async {
                let audio = AVAudioSession.sharedInstance()
                try? audio.setActive(true, options: [])
                let volume = audio.outputVolume
                DispatchQueue.main.async { VolumeCombo.shared.last = volume }
            }
        }
    }

    private func listen(_ volume: Float) {
        last = volume
        AppLog.log("combinaison volume prête (volume actuel \(Int(volume * 100)) %)")
        observation = AVAudioSession.sharedInstance().observe(\.outputVolume, options: [.new]) { [weak self] session, _ in
            let now = session.outputVolume
            DispatchQueue.main.async { self?.changed(now) }
        }
    }

    private var armedAt: Date?

    private func changed(_ volume: Float) {
        defer { last = volume }
        guard last >= 0, volume != last else { return }
        let now = Date()
        let up = volume > last
        print("[StrasDrive] volume \(up ? "+" : "−") détecté")
        // Étape finale : après la séquence, les deux boutons ensemble. iOS ne remonte parfois qu'un seul des deux
        // appuis (ou deux très rapprochés) : tout appui dans les 2 s qui suivent la séquence ouvre le journal.
        if let armed = armedAt {
            if now.timeIntervalSince(armed) < 2 {
                armedAt = nil
                presses.removeAll()
                AppLog.log("journal ouvert (combinaison volume)")
                openLogs()
                return
            }
            armedAt = nil
        }
        presses.append((up, now))
        presses = presses.filter { now.timeIntervalSince($0.at) < 10 }
        if presses.suffix(pattern.count).map({ $0.up }) == pattern {
            armedAt = now
            presses.removeAll()
        }
    }

    private func openLogs() {
        guard let root = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
            .flatMap({ $0.windows }).first(where: { $0.isKeyWindow })?.rootViewController else { return }
        var top = root
        while let next = top.presentedViewController { top = next }
        if top is UIHostingController<AppLogView> { return }
        let host = UIHostingController(rootView: AppLogView())
        host.modalPresentationStyle = .pageSheet
        top.present(host, animated: true)
    }
}
