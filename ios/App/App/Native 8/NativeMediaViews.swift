import SwiftUI
import AVFoundation
import CoreLocation
import WebKit

// MARK: - Chat : photos et messages vocaux

struct ChatMediaView: View {
    let rideId: String
    let message: JSON
    let mine: Bool
    @State private var url: URL?
    @State private var failed = false
    @StateObject private var audio = AudioPlayback()

    var body: some View {
        Group {
            if message.s("type") == "image" {
                if let url = url {
                    AsyncImage(url: url) { image in image.resizable().scaledToFit() } placeholder: { ProgressView() }
                        .frame(maxWidth: 220, maxHeight: 260)
                } else { Text(failed ? "Photo indisponible" : "Chargement…").foregroundColor(Theme.muted) }
            } else {
                Button { audio.toggle(url) } label: {
                    HStack(spacing: 8) {
                        Image(systemName: audio.playing ? "pause.circle.fill" : "play.circle.fill").font(.system(size: 28))
                        Text("Message vocal · \(Int(message.d("duration"))) s")
                    }.foregroundColor(mine ? .black : .white)
                }.disabled(url == nil)
            }
        }
        .padding(10)
        .background(mine ? Theme.gold : Theme.card)
        .clipShape(RoundedRectangle(cornerRadius: 14))
        .onAppear { load() }
    }

    private func load() {
        guard url == nil else { return }
        Task {
            let id = message.s("id")
            let res = try? await NativeAPI.shared.call("GET", "/rides/\(rideId)/media?messageId=\(id)")
            if let s = res?.s("url"), let u = URL(string: s) { url = u } else { failed = true }
        }
    }
}

final class AudioPlayback: ObservableObject {
    @Published var playing = false
    private var player: AVPlayer?
    private var observer: NSObjectProtocol?

    func toggle(_ url: URL?) {
        if playing { player?.pause(); playing = false; return }
        guard let url = url else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.mixWithOthers])
        let item = AVPlayerItem(url: url)
        player = AVPlayer(playerItem: item)
        observer = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            self?.playing = false
        }
        player?.play()
        playing = true
    }
}

final class VoiceRecorder: NSObject, ObservableObject {
    @Published var recording = false
    private var recorder: AVAudioRecorder?
    private var startedAt = Date()
    private let file = FileManager.default.temporaryDirectory.appendingPathComponent("vocal.m4a")

    func start() {
        AVAudioSession.sharedInstance().requestRecordPermission { granted in
            DispatchQueue.main.async {
                guard granted else { return }
                try? AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker])
                try? AVAudioSession.sharedInstance().setActive(true)
                let settings: [String: Any] = [
                    AVFormatIDKey: Int(kAudioFormatMPEG4AAC), AVSampleRateKey: 22050,
                    AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32000,
                ]
                self.recorder = try? AVAudioRecorder(url: self.file, settings: settings)
                self.recorder?.record(forDuration: 60)
                self.startedAt = Date()
                self.recording = true
            }
        }
    }

    /// Arrête l'enregistrement et renvoie (données, durée en secondes).
    func stop() -> (Data, Double)? {
        recorder?.stop()
        recording = false
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.mixWithOthers])
        let duration = max(1, min(60, Date().timeIntervalSince(startedAt)))
        guard let data = try? Data(contentsOf: file), data.count > 0, data.count <= 1_000_000 else { return nil }
        return (data, duration.rounded())
    }
}

// MARK: - Scanner de QR code (chauffeur favori)

struct QRScannerView: UIViewControllerRepresentable {
    let onCode: (String) -> Void
    func makeUIViewController(context: Context) -> ScannerController {
        let vc = ScannerController()
        vc.onCode = onCode
        return vc
    }
    func updateUIViewController(_ vc: ScannerController, context: Context) {}

    final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
        var onCode: ((String) -> Void)?
        private let session = AVCaptureSession()
        private var done = false

        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .black
            guard let device = AVCaptureDevice.default(for: .video),
                  let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) else { return }
            session.addInput(input)
            let output = AVCaptureMetadataOutput()
            guard session.canAddOutput(output) else { return }
            session.addOutput(output)
            output.setMetadataObjectsDelegate(self, queue: .main)
            output.metadataObjectTypes = [.qr]
            let preview = AVCaptureVideoPreviewLayer(session: session)
            preview.frame = view.bounds
            preview.videoGravity = .resizeAspectFill
            view.layer.addSublayer(preview)
            DispatchQueue.global(qos: .userInitiated).async { self.session.startRunning() }
        }

        override func viewDidLayoutSubviews() {
            super.viewDidLayoutSubviews()
            view.layer.sublayers?.first(where: { $0 is AVCaptureVideoPreviewLayer })?.frame = view.bounds
        }

        override func viewWillDisappear(_ animated: Bool) {
            super.viewWillDisappear(animated)
            if session.isRunning { session.stopRunning() }
        }

        func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
            guard !done, let code = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
            done = true
            session.stopRunning()
            onCode?(code)
        }
    }
}

struct ScanFavoriteView: View {
    @Environment(\.presentationMode) private var presentation
    @State private var claim: JSON?
    @State private var message = ""
    @State private var needsConfirm = false
    @State private var working = false
    @State private var done = false

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            if done {
                VStack(spacing: 14) {
                    Text("Chauffeur ajouté en favori").font(.system(size: 22, weight: .bold)).foregroundColor(Theme.ok)
                    Button("Terminer") { presentation.wrappedValue.dismiss() }.buttonStyle(GoldButtonStyle())
                }.padding(20)
            } else if let c = claim {
                VStack(spacing: 14) {
                    Text(c.o("driver").s("name", "Votre chauffeur")).font(.system(size: 24, weight: .bold)).foregroundColor(Theme.text)
                    Text(needsConfirm ? "Vous avez déjà un chauffeur favori. Le remplacer par celui-ci ?" : "Il verra votre prénom dans sa liste de clients privés. Vous pourrez le retirer à tout moment.")
                        .foregroundColor(Theme.muted).multilineTextAlignment(.center)
                    ErrorText(message: message)
                    Button { link(confirm: needsConfirm) } label: { if working { ProgressView() } else { Text(needsConfirm ? "Remplacer" : "Ajouter en favori") } }
                        .buttonStyle(GoldButtonStyle()).disabled(working)
                }.padding(20)
            } else {
                ZStack(alignment: .bottom) {
                    QRScannerView { handle($0) }.ignoresSafeArea()
                    Text(message.isEmpty ? "Scannez le QR code de votre chauffeur" : message)
                        .foregroundColor(Theme.text).padding(10).background(Color.black.opacity(0.6)).clipShape(RoundedRectangle(cornerRadius: 10)).padding(24)
                }
            }
        }
        .navigationBarTitle("Scanner un chauffeur", displayMode: .inline)
    }

    private func token(from raw: String) -> String? {
        guard let url = URL(string: raw), let fragment = url.fragment else { return nil }
        for part in fragment.split(separator: "&") where part.hasPrefix("invite=") {
            let value = String(part.dropFirst("invite=".count)).removingPercentEncoding ?? ""
            if value.count == 43 { return value }
        }
        return nil
    }

    private func handle(_ raw: String) {
        guard let url = URL(string: raw), url.host == "strasdrive.fr", url.path == "/join", let t = token(from: raw) else {
            message = "Ce QR code ne provient pas de StrasDrive."
            return
        }
        Task {
            do { claim = try await NativeAPI.shared.call("POST", "/private-clients/scan", body: ["token": t]) }
            catch { message = error.localizedDescription }
        }
    }

    private func link(confirm: Bool) {
        guard let c = claim else { return }
        working = true; message = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/private-clients/redeem", body: ["claimToken": c.s("claimToken"), "confirmReplacement": confirm])
                if res.b("requiresConfirmation") { needsConfirm = true }
                else if res.b("ok") || res.has("ok") { done = true }
                else { message = res.s("error", "Impossible d’ajouter ce chauffeur") }
            } catch { message = error.localizedDescription }
            working = false
        }
    }
}

// MARK: - Alertes routières (chauffeur)

struct RoadAlertsView: View {
    @ObservedObject private var location = NativeLocation.shared
    @State private var alerts: [JSON] = []
    @State private var message = ""
    @State private var error = ""

    var body: some View {
        Screen("Alertes routières") {
            ErrorText(message: error)
            Text(message).foregroundColor(Theme.ok).font(.system(size: 14))
            HStack(spacing: 10) {
                Button { report("police") } label: { Label("Police", systemImage: "exclamationmark.shield.fill") }.buttonStyle(GoldButtonStyle())
                Button { report("radar") } label: { Label("Radar", systemImage: "camera.fill") }.buttonStyle(GoldButtonStyle(filled: false))
            }
            if alerts.isEmpty { Text("Aucune alerte à proximité.").foregroundColor(Theme.muted) }
            ForEach(Array(alerts.enumerated()), id: \.offset) { _, a in
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(a.s("kind") == "radar" ? "Radar" : "Contrôle de police").foregroundColor(Theme.text).font(.system(size: 16, weight: .bold))
                            Spacer()
                            if let d = distance(a) { Text(kmLabel(d)).foregroundColor(Theme.gold) }
                        }
                        if a.s("kind") == "police", !a.s("id").isEmpty, !a.s("id").hasPrefix("osm") {
                            HStack(spacing: 10) {
                                Button { vote(a.s("id"), true) } label: { Text("Toujours là") }.buttonStyle(GoldButtonStyle(filled: false))
                                Button { vote(a.s("id"), false) } label: { Text("Plus là") }.buttonStyle(GoldButtonStyle(filled: false, danger: true))
                            }
                        }
                    }
                }
            }
        }
        .onAppear { NativeLocation.shared.start(background: false); load() }
    }

    private func distance(_ a: JSON) -> Double? {
        guard let here = location.last, a.has("lat") else { return nil }
        return here.distance(from: CLLocation(latitude: a.d("lat"), longitude: a.d("lng")))
    }

    private func load() {
        guard let here = location.last else { return }
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/drivers/me/road-alerts?lat=\(here.coordinate.latitude)&lng=\(here.coordinate.longitude)")
                alerts = res.a("alerts")
            } catch { self.error = error.localizedDescription }
        }
    }

    private func report(_ kind: String) {
        guard let here = location.last else { error = "Position GPS indisponible."; return }
        error = ""; message = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/drivers/me/road-alerts", body: [
                    "kind": kind, "lat": here.coordinate.latitude, "lng": here.coordinate.longitude,
                ])
                message = res.b("merged") ? "Signalement confirmé." : "Signalement envoyé, merci !"
                alerts = res.a("alerts")
            } catch { self.error = error.localizedDescription }
        }
    }

    private func vote(_ id: String, _ present: Bool) {
        Task {
            do { _ = try await NativeAPI.shared.call("POST", "/drivers/me/road-alerts/\(id)/vote", body: ["present": present]); load() }
            catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Appel vocal pendant la course

/// Pendant un appel, les sons de l'app ne doivent pas reprendre la main sur le micro.
var callInProgress = false

/// Panneau d'appel affiché au-dessus de tous les écrans (guidage compris), sans les bloquer.
/// La page /call.html du site gère le son ; l'app fait les requêtes à sa place : elle ne reçoit jamais le jeton.
@MainActor
final class CallCenter: NSObject, ObservableObject, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    static let shared = CallCenter()
    @Published private(set) var active = false
    private var window: UIWindow?
    private var web: WKWebView?
    private var rideId = ""
    private var seen = Set<String>()

    /// À chaque mise à jour de la course : un appel entrant arrive comme dernier message.
    func inspect(_ ride: JSON, me: String) {
        guard let last = ride.a("messages").last, last.s("type") == "call", last.s("from") != me else { return }
        let call = last.s("id"), id = ride.s("id")
        guard !call.isEmpty, seen.insert(call).inserted else { return }
        Task {
            let state = try? await NativeAPI.shared.call("POST", "/rides/\(id)/call", body: ["action": "state", "callId": call])
            if state?.s("status") == "ringing" { open(ride: id, me: me, call: call) }
        }
    }

    func start(ride: String, me: String) { open(ride: ride, me: me, call: nil) }

    private func open(ride: String, me: String, call: String?) {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard !active, let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else { return }
        var page = URLComponents(string: "https://strasdrive.fr/call.html")
        page?.queryItems = [
            URLQueryItem(name: "role", value: call == nil ? "caller" : "callee"),
            URLQueryItem(name: "name", value: me == "rider" ? "Votre chauffeur" : "Passager"),
        ] + (call.map { [URLQueryItem(name: "call", value: $0)] } ?? [])
        guard let url = page?.url else { return }
        rideId = ride; active = true; callInProgress = true

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "call")
        let view = WKWebView(frame: .zero, configuration: config)
        view.uiDelegate = self
        view.navigationDelegate = self
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.scrollView.isScrollEnabled = false
        view.scrollView.contentInsetAdjustmentBehavior = .never

        // La fenêtre a la taille du panneau : le reste de l'écran reste utilisable.
        let top = scene.windows.first { $0.isKeyWindow }?.safeAreaInsets.top ?? 44
        let size = scene.coordinateSpace.bounds.size
        let width = min(size.width - 20, 420)
        let panel = UIWindow(windowScene: scene)
        panel.frame = CGRect(x: (size.width - width) / 2, y: top + 6, width: width, height: 84)
        panel.windowLevel = .alert
        panel.backgroundColor = .clear
        let host = UIViewController()
        host.view = view
        panel.rootViewController = host
        panel.isHidden = false
        window = panel; web = view
        view.load(URLRequest(url: url))
    }

    private func close() {
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "call")
        web?.stopLoading()
        web?.loadHTMLString("", baseURL: nil)
        window?.isHidden = true
        window?.rootViewController = nil
        window = nil; web = nil; active = false; callInProgress = false
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let text = message.body as? String, let data = text.data(using: .utf8),
              let m = (try? JSONSerialization.jsonObject(with: data)) as? JSON else { return }
        if m.s("type") == "close" { close(); return }
        guard m.s("type") == "api" else { return }
        let id = m.i("id"), ride = rideId, body = m.o("body")
        Task {
            var result: Any = NSNull(), failure: Any = NSNull()
            do { result = try await NativeAPI.shared.call("POST", "/rides/\(ride)/call", body: body) }
            catch { failure = error.localizedDescription }
            guard let data = try? JSONSerialization.data(withJSONObject: [id, result, failure]), let args = String(data: data, encoding: .utf8) else { return }
            web?.evaluateJavaScript("window.callReply(...\(args));0", completionHandler: nil)
        }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == "strasdrive.fr" && type == .microphone ? .grant : .deny)
    }
    /// Page absente ou hors réseau : le panneau se ferme au lieu de rester vide.
    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let ok = ((navigationResponse.response as? HTTPURLResponse)?.statusCode ?? 200) < 400
        decisionHandler(ok ? .allow : .cancel)
        if !ok { close() }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { if webView === web { close() } }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { if webView === web { close() } }
}
