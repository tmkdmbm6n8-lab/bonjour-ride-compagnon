import SwiftUI
import AVFoundation
import CoreLocation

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
        .background(mine ? Theme.accent : Theme.card)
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
        let item = AVPlayerItem(url: url)
        let voice = AVPlayer(playerItem: item)
        player = voice
        if let old = observer { NotificationCenter.default.removeObserver(old) }
        observer = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            self?.playing = false
        }
        playing = true
        AppAudio.playback()
        // Le vocal part dès que le son est réglé, sauf s'il a été arrêté entre-temps.
        AppAudio.queue.async { DispatchQueue.main.async { if self.playing, self.player === voice { voice.play() } } }
    }
}

final class VoiceRecorder: NSObject, ObservableObject {
    @Published var recording = false
    /// Passe à vrai au bout d'une minute : le vocal part tout seul.
    @Published var full = false
    private(set) var startedAt = Date()
    /// Volume de la voix, de 0 à 1, un point toutes les 55 ms.
    private(set) var levels: [CGFloat] = []
    private(set) var lastLevel = Date()
    static let every = 0.055
    private var meter: Timer?
    private var loud: CGFloat = 0
    private var recorder: AVAudioRecorder?
    private let file = FileManager.default.temporaryDirectory.appendingPathComponent("vocal.m4a")

    /// Faux si l'enregistrement a été annulé avant même d'avoir démarré.
    private var wanted = false
    private var attempt = 0

    func start() {
        wanted = true
        attempt += 1
        let mine = attempt
        let file = self.file
        AVAudioSession.sharedInstance().requestRecordPermission { granted in
            guard granted else { return }
            AppAudio.queue.async {
                try? AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker])
                try? AVAudioSession.sharedInstance().setActive(true)
                let settings: [String: Any] = [
                    AVFormatIDKey: Int(kAudioFormatMPEG4AAC), AVSampleRateKey: 22050,
                    AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32000,
                ]
                let recorder = try? AVAudioRecorder(url: file, settings: settings)
                recorder?.isMeteringEnabled = true
                recorder?.record(forDuration: 60)
                DispatchQueue.main.async { self.began(recorder, mine) }
            }
        }
    }

    private func began(_ recorder: AVAudioRecorder?, _ mine: Int) {
        guard wanted, mine == attempt else {
            recorder?.stop()
            if !wanted { AppAudio.playback() }
            return
        }
        self.recorder = recorder
        startedAt = Date(); lastLevel = Date()
        levels = []; loud = 0; full = false
        recording = true
        let meter = Timer(timeInterval: VoiceRecorder.every, repeats: true) { [weak self] _ in self?.measure() }
        self.meter = meter
        RunLoop.main.add(meter, forMode: .common)
    }

    /// Arrête l'enregistrement et renvoie (données, durée en secondes).
    func stop() -> (Data, Double)? {
        wanted = false
        guard recording else { return nil }
        close()
        AppAudio.playback()
        let duration = max(1, min(60, Date().timeIntervalSince(startedAt)))
        guard let data = try? Data(contentsOf: file), data.count > 0, data.count <= 1_000_000 else { return nil }
        return (data, duration.rounded())
    }

    func cancel() {
        wanted = false
        guard recording else { return }
        close()
        recorder?.deleteRecording()
        AppAudio.playback()
    }

    private func close() {
        meter?.invalidate(); meter = nil
        recorder?.stop()
        recording = false
    }

    private func measure() {
        recorder?.updateMeters()
        let decibels = CGFloat(recorder?.averagePower(forChannel: 0) ?? -160)
        loud = max(min(1, max(0, (decibels + 50) / 38)), loud * 0.7)
        levels.append(loud)
        if levels.count > 200 { levels.removeFirst(levels.count - 200) }
        lastLevel = Date()
        if Date().timeIntervalSince(startedAt) >= 60 { full = true }
    }
}

/// Ondes du micro : un trait par instant, haut quand on parle fort, qui défile vers la gauche.
struct VoiceWave: View {
    let voice: VoiceRecorder
    var body: some View {
        TimelineView(.animation) { time in
            Canvas { context, size in
                let step: CGFloat = 5, bar: CGFloat = 3
                let slide = min(1, max(0, CGFloat(time.date.timeIntervalSince(voice.lastLevel) / VoiceRecorder.every))) * step
                let levels = voice.levels
                for i in 0...(Int(size.width / step) + 1) {
                    let x = size.width - CGFloat(i) * step - slide
                    let known = i < levels.count
                    let level = known ? levels[levels.count - 1 - i] : 0
                    let tall = max(bar, level * size.height * (i == 0 ? slide / step : 1))
                    // Le bord gauche s'efface ; avant le premier mot, de simples points.
                    let alpha = Double(max(0, min(1, x / 28))) * (known ? 1 : 0.3)
                    let line = Path(roundedRect: CGRect(x: x, y: (size.height - tall) / 2, width: bar, height: tall), cornerRadius: bar / 2)
                    context.fill(line, with: .color(Color.white.opacity(alpha)))
                }
            }
        }
        .frame(height: 34).accessibilityHidden(true)
    }
}

/// Vocal en cours : supprimer, ondes, durée, envoyer.
struct VoiceBar: View {
    let voice: VoiceRecorder
    let onCancel: () -> Void
    let onSend: () -> Void
    var body: some View {
        HStack(spacing: 10) {
            Button(action: onCancel) { Image(systemName: "xmark").font(.system(size: 16, weight: .semibold)).foregroundColor(.white).frame(width: 40, height: 40).background(Circle().fill(Color(sd: 0x2A2A2F))) }
                .accessibilityLabel("Supprimer le vocal")
            VoiceWave(voice: voice)
            TimelineView(.periodic(from: voice.startedAt, by: 1)) { time in
                let seconds = max(0, min(60, Int(time.date.timeIntervalSince(voice.startedAt) + 0.05)))
                Text("\(seconds / 60):\(String(format: "%02d", seconds % 60))").font(.system(size: 14, weight: .semibold).monospacedDigit()).foregroundColor(.white)
            }
            Button(action: onSend) { Image(systemName: "arrow.up").font(.system(size: 17, weight: .bold)).foregroundColor(.black).frame(width: 40, height: 40).background(Circle().fill(Color.white)) }
                .accessibilityLabel("Envoyer le vocal")
        }
        .padding(6).background(Capsule().fill(Color(sd: 0x1A1A1D))).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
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
        .navigationBarBackButtonHidden(true)
        .sheetBar("Scanner un chauffeur") { presentation.wrappedValue.dismiss() }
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
                            if let d = distance(a) { Text(kmLabel(d)).foregroundColor(Theme.accent) }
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
