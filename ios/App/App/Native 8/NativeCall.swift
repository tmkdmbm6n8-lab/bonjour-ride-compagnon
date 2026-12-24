import SwiftUI
import AVFoundation
import CallKit
import PushKit
import WebRTC

/// Pendant un appel, les sons de l'app ne doivent pas reprendre la main sur le micro.
var callInProgress = false {
    didSet { if oldValue != callInProgress { NotificationCenter.default.post(name: Notification.Name("StrasDriveCallChanged"), object: nil) } }
}

// MARK: - Appel vocal pendant la course

/// Vrai appel téléphonique : il sonne app fermée ou iPhone verrouillé (PushKit + CallKit).
/// Compatible avec la page /call.html utilisée par le site et Android.
@MainActor
final class CallCenter: NSObject, ObservableObject {
    static let shared = CallCenter()

    struct Call { let uuid: UUID; let rideId: String; let name: String; let outgoing: Bool; var id: String }
    @Published private(set) var call: Call?
    @Published private(set) var status = ""
    @Published private(set) var name = ""
    @Published private(set) var connectedAt: Date?
    @Published private(set) var muted = false
    @Published private(set) var speaker = false
    var active: Bool { call != nil }

    private let provider: CXProvider
    private let controller = CXCallController()
    private var registry: PKPushRegistry?
    private var token = ""
    private var peer: CallPeer?
    private var follow: Task<Void, Never>?
    private var watchdog: Task<Void, Never>?
    private var answered = false
    private var lostAt: Date?
    private var seen = Set<String>()
    private var panel: UIWindow?

    private override init() {
        let config = CXProviderConfiguration()
        config.supportsVideo = false
        config.maximumCallGroups = 1
        config.maximumCallsPerCallGroup = 1
        config.supportedHandleTypes = [.generic]
        config.includesCallsInRecents = false
        provider = CXProvider(configuration: config)
        super.init()
        provider.setDelegate(self, queue: nil)
        let audio = RTCAudioSession.sharedInstance()
        audio.useManualAudio = true
        audio.isAudioEnabled = false
    }

    /// Au lancement, même quand c'est l'appel entrant qui réveille l'app.
    func install() {
        guard registry == nil else { return }
        let r = PKPushRegistry(queue: .main)
        r.delegate = self
        r.desiredPushTypes = [.voIP]
        registry = r
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in CallCenter.shared.showPanel() }
        }
    }

    /// Une fois connecté : le serveur sait que ce téléphone peut sonner.
    func register() {
        let value = token
        guard !value.isEmpty else { return }
        Task { _ = try? await NativeAPI.shared.call("POST", "/notifications/call-device", body: ["token": value, "platform": "ios"]) }
    }

    // MARK: Appel entrant

    /// Secours quand l'app est ouverte : l'appel arrive aussi comme dernier message de la course.
    func inspect(_ ride: JSON, me: String) {
        StopCheck.inspect(ride, me: me)
        guard let last = ride.a("messages").last, last.s("type") == "call", last.s("from") != me else { return }
        let id = last.s("id"), rideId = ride.s("id")
        guard !id.isEmpty, seen.insert(id).inserted else { return }
        Task {
            let state = try? await api(rideId, ["action": "state", "callId": id])
            if state?.s("status") == "ringing", call?.id != id { incoming(id: id, rideId: rideId, name: me == "rider" ? "Votre chauffeur" : "Passager") {} }
        }
    }

    /// Apple exige qu'un appel soit annoncé au système à chaque notification d'appel, même périmé.
    private func incoming(id: String, rideId: String, name: String, done: @escaping () -> Void) {
        let uuid = UUID(uuidString: id) ?? UUID()
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: name)
        update.localizedCallerName = name
        update.hasVideo = false
        update.supportsHolding = false; update.supportsGrouping = false; update.supportsUngrouping = false; update.supportsDTMF = false
        let busy = call != nil && call?.id != id
        seen.insert(id)
        provider.reportNewIncomingCall(with: uuid, update: update) { error in
            done()
            Task { @MainActor in
                // Déjà annoncé par l'autre chemin, ou refusé par « Ne pas déranger ».
                guard error == nil else { return }
                if busy || self.call != nil { self.provider.reportCall(with: uuid, endedAt: nil, reason: .failed); return }
                self.begin(Call(uuid: uuid, rideId: rideId, name: name, outgoing: false, id: id), "Appel entrant…")
                self.watch()
            }
        }
    }

    private func begin(_ c: Call, _ text: String) {
        call = c; name = c.name; status = text
        connectedAt = nil; muted = false; speaker = false; answered = false; lostAt = nil
        callInProgress = true
    }

    // MARK: Appel sortant

    func start(ride: String, me: String) {
        guard call == nil else { return }
        let name = me == "rider" ? "Votre chauffeur" : "Passager"
        AVAudioSession.sharedInstance().requestRecordPermission { granted in
            Task { @MainActor in
                guard self.call == nil else { return }
                guard granted else { self.name = name; self.status = "Autorisez le micro dans Réglages > StrasDrive."; self.showPanel(always: true); self.hidePanelSoon(); return }
                let c = Call(uuid: UUID(), rideId: ride, name: name, outgoing: true, id: "")
                self.begin(c, "Appel…")
                self.showPanel()
                self.announce(c)
            }
        }
    }

    /// Demande au système d'ouvrir l'appel sortant.
    private func announce(_ c: Call) {
        let action = CXStartCallAction(call: c.uuid, handle: CXHandle(type: .generic, value: c.name))
        controller.request(CXTransaction(action: action)) { error in
            if error != nil { Task { @MainActor in self.finish("Appel impossible", reason: nil) } }
        }
    }

    // MARK: Liaison

    private func api(_ ride: String, _ body: JSON) async throws -> JSON {
        try await NativeAPI.shared.call("POST", "/rides/\(ride)/call", body: body)
    }

    private func makePeer(_ c: Call, servers known: [JSON] = []) async throws -> CallPeer {
        var servers = known
        if servers.isEmpty { servers = try await api(c.rideId, ["action": "ice"]).a("iceServers") }
        guard call?.uuid == c.uuid else { throw CancellationError() }
        let p = try CallPeer(servers: servers)
        p.onState = { [weak self] state in Task { @MainActor in self?.changed(state, c.uuid) } }
        p.onBye = { [weak self] in Task { @MainActor in if self?.call?.uuid == c.uuid { self?.finish("Appel terminé", tell: false, reason: .remoteEnded) } } }
        peer = p
        return p
    }

    private func dial(_ c: Call) {
        Task {
            do {
                // L'autre téléphone sonne d'abord ; la liaison se prépare pendant ce temps.
                let ready = try await api(c.rideId, ["action": "start"])
                let id = ready.s("callId")
                guard call?.uuid == c.uuid else { _ = try? await api(c.rideId, ["action": "end", "callId": id]); return }
                call?.id = id
                status = "Ça sonne…"
                provider.reportOutgoingCall(with: c.uuid, startedConnectingAt: nil)
                watch()
                let p = try await makePeer(c, servers: ready.a("iceServers"))
                let offer = try await p.offer()
                guard call?.uuid == c.uuid else { return }
                _ = try await api(c.rideId, ["action": "offer", "callId": id, "offer": offer])
            } catch { if call?.uuid == c.uuid, connectedAt == nil { finish(error.localizedDescription, reason: .failed) } }
        }
    }

    private func pickUp(_ c: Call) {
        answered = true
        status = "Connexion…"
        showPanel()
        giveUpLater()
        Task {
            do {
                let offer = try await api(c.rideId, ["action": "state", "callId": c.id, "wait": true]).s("offer")
                guard !offer.isEmpty else { throw NativeError(message: "Appel terminé") }
                let p = try await makePeer(c)
                let answer = try await p.answer(offer)
                guard call?.uuid == c.uuid else { return }
                _ = try await api(c.rideId, ["action": "answer", "callId": c.id, "answer": answer])
            } catch { if call?.uuid == c.uuid { finish(error.localizedDescription, reason: .failed) } }
        }
    }

    /// Suit l'appel côté serveur : réponse, refus, fin.
    private func watch() {
        follow?.cancel()
        follow = Task {
            var failures = 0, first = true
            while !Task.isCancelled, let c = call {
                if !first { try? await Task.sleep(nanoseconds: connectedAt != nil ? 10_000_000_000 : (c.outgoing ? 700_000_000 : 1_500_000_000)) }
                first = false
                if Task.isCancelled || call?.uuid != c.uuid { return }
                do {
                    let s = try await api(c.rideId, ["action": "state", "callId": c.id])
                    failures = 0
                    guard !Task.isCancelled, call?.uuid == c.uuid else { return }
                    switch s.s("status") {
                    case "declined": finish("Appel refusé", tell: false, reason: .declinedElsewhere); return
                    case "missed": finish(c.outgoing ? "Pas de réponse" : "Appel manqué", tell: false, reason: .unanswered); return
                    case "ended": finish("Appel terminé", tell: false, reason: .remoteEnded); return
                    default: break
                    }
                    if c.outgoing, !answered, s.has("answer") {
                        answered = true; status = "Connexion…"
                        giveUpLater()
                        do { try await peer?.accept(s.s("answer")) }
                        catch { if call?.uuid == c.uuid { finish("Appel impossible, réessayez", reason: .failed) }; return }
                    }
                } catch {
                    if Task.isCancelled { return }
                    failures += 1
                    let expired = (error as? NativeError)?.code == "SESSION_EXPIRED"
                    if connectedAt == nil, expired || failures > 5 { finish("Appel impossible", tell: false, reason: .failed); return }
                }
            }
        }
    }

    private func giveUpLater() {
        watchdog?.cancel()
        watchdog = Task {
            try? await Task.sleep(nanoseconds: 25_000_000_000)
            if !Task.isCancelled, call != nil, connectedAt == nil { finish("Connexion impossible sur ce réseau", reason: .failed) }
        }
    }

    private func changed(_ state: RTCPeerConnectionState, _ uuid: UUID) {
        guard let c = call, c.uuid == uuid else { return }
        switch state {
        case .connected:
            lostAt = nil
            if connectedAt == nil {
                connectedAt = Date()
                if c.outgoing { provider.reportOutgoingCall(with: uuid, connectedAt: nil) }
            }
        case .disconnected:
            let lost = Date(); lostAt = lost
            Task {
                try? await Task.sleep(nanoseconds: 12_000_000_000)
                if lostAt == lost, call?.uuid == uuid { finish("Connexion perdue", reason: .failed) }
            }
        case .failed: finish("Connexion impossible sur ce réseau", reason: .failed)
        default: break
        }
    }

    // MARK: Boutons et fin

    func hangUp() {
        guard let c = call else { return }
        controller.request(CXTransaction(action: CXEndCallAction(call: c.uuid))) { error in
            if error != nil { Task { @MainActor in self.finish("Appel terminé", reason: .remoteEnded) } }
        }
    }

    func toggleMute() {
        guard let c = call else { return }
        controller.request(CXTransaction(action: CXSetMutedCallAction(call: c.uuid, muted: !muted))) { _ in }
    }

    func toggleSpeaker() {
        speaker.toggle()
        let port: AVAudioSession.PortOverride = speaker ? .speaker : .none
        AppAudio.queue.async { try? AVAudioSession.sharedInstance().overrideOutputAudioPort(port) }
    }

    /// `reason` : fin annoncée au système ; nil quand c'est lui qui l'a demandée.
    private func finish(_ text: String, tell: Bool = true, reason: CXCallEndedReason?) {
        guard let c = call else { return }
        call = nil; callInProgress = false
        status = text; connectedAt = nil
        follow?.cancel(); watchdog?.cancel()
        let old = peer
        peer = nil
        old?.bye()
        if let reason { provider.reportCall(with: c.uuid, endedAt: nil, reason: reason) }
        // L'app peut être en arrière-plan : iOS lui laisse le temps de prévenir le serveur.
        let background = BackgroundTime()
        background.id = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(background.id) }
        Task {
            if tell, !c.id.isEmpty { _ = try? await api(c.rideId, ["action": "end", "callId": c.id]) }
            try? await Task.sleep(nanoseconds: 300_000_000)
            old?.close()
            UIApplication.shared.endBackgroundTask(background.id)
        }
        hidePanelSoon()
    }

    // MARK: Panneau pendant l'appel (au-dessus de tous les écrans, sans les bloquer)

    private func showPanel(always: Bool = false) {
        guard panel == nil, always || (call.map { $0.outgoing || answered } ?? false) else { return }
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) else { return }
        let top = scene.windows.first { $0.isKeyWindow }?.safeAreaInsets.top ?? 44
        let size = scene.coordinateSpace.bounds.size, width = min(size.width - 20, 420)
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: (size.width - width) / 2, y: top + 6, width: width, height: 84)
        window.windowLevel = .alert
        window.backgroundColor = .clear
        let host = UIHostingController(rootView: CallPanel(center: self))
        host.view.backgroundColor = .clear
        window.rootViewController = host
        window.isHidden = false
        panel = window
    }

    private func hidePanelSoon() {
        Task {
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            guard call == nil else { return }
            panel?.isHidden = true
            panel?.rootViewController = nil
            panel = nil
        }
    }
}

extension CallCenter: PKPushRegistryDelegate {
    nonisolated func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        let value = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
        Task { @MainActor in self.token = value; self.register() }
    }

    nonisolated func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        Task { @MainActor in self.token = "" }
    }

    /// Reçu sur la file principale : l'appel doit être annoncé avant de rendre la main.
    nonisolated func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
        let data = payload.dictionaryPayload
        let id = data["callId"] as? String ?? "", ride = data["rideId"] as? String ?? "", name = data["name"] as? String ?? "StrasDrive"
        MainActor.assumeIsolated { self.incoming(id: id, rideId: ride, name: name, done: completion) }
    }
}

extension CallCenter: CXProviderDelegate {
    nonisolated func providerDidReset(_ provider: CXProvider) {
        Task { @MainActor in self.finish("Appel terminé", reason: nil) }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        MainActor.assumeIsolated {
            guard let c = self.call, c.uuid == action.callUUID else { action.fail(); return }
            CallPeer.prepareAudio()
            action.fulfill()
            self.dial(c)
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        MainActor.assumeIsolated {
            guard let c = self.call, c.uuid == action.callUUID else { action.fail(); return }
            CallPeer.prepareAudio()
            action.fulfill()
            self.pickUp(c)
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        MainActor.assumeIsolated {
            if self.call?.uuid == action.callUUID { self.finish("Appel terminé", reason: nil) }
            action.fulfill()
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        MainActor.assumeIsolated {
            self.muted = action.isMuted
            self.peer?.mute(action.isMuted)
            action.fulfill()
        }
    }

    nonisolated func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        let audio = RTCAudioSession.sharedInstance()
        audio.audioSessionDidActivate(audioSession)
        audio.isAudioEnabled = true
    }

    nonisolated func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        let audio = RTCAudioSession.sharedInstance()
        audio.isAudioEnabled = false
        audio.audioSessionDidDeactivate(audioSession)
        // Les sons de l'app reprennent leur réglage habituel.
        AppAudio.playback()
    }
}

private struct CallPanel: View {
    @ObservedObject var center: CallCenter

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(center.name).font(.system(size: 17, weight: .bold)).foregroundColor(.white).lineLimit(1)
                Group {
                    if let start = center.connectedAt { Text(start, style: .timer) } else { Text(center.status) }
                }
                .font(.system(size: 14)).foregroundColor(Color(white: 0.75)).lineLimit(2)
            }
            Spacer(minLength: 4)
            if center.active {
                if center.connectedAt != nil {
                    button(center.muted ? "mic.slash.fill" : "mic.fill", center.muted ? "Rétablir le micro" : "Couper le micro", on: center.muted) { center.toggleMute() }
                }
                button("speaker.wave.2.fill", "Haut-parleur", on: center.speaker) { center.toggleSpeaker() }
                Button { center.hangUp() } label: {
                    Image(systemName: "phone.down.fill").font(.system(size: 20)).foregroundColor(.white).frame(width: 50, height: 50).background(Theme.danger).clipShape(Circle())
                }.accessibilityLabel("Raccrocher")
            }
        }
        .padding(.horizontal, 14)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.raised)
        .clipShape(RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Theme.line, lineWidth: 1))
        .ignoresSafeArea()
    }

    private func button(_ icon: String, _ label: String, on: Bool, _ tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            Image(systemName: icon).font(.system(size: 18)).foregroundColor(on ? .black : .white).frame(width: 46, height: 46)
                .background(on ? Theme.accent : Color(white: 0.24)).clipShape(Circle())
        }.accessibilityLabel(label)
    }
}

// MARK: - Son de l'appel (WebRTC)

/// Toutes les adresses réseau partent en une fois avec la description : un seul aller-retour par le serveur.
final class CallPeer: NSObject, RTCPeerConnectionDelegate, RTCDataChannelDelegate {
    private static let factory: RTCPeerConnectionFactory = {
        RTCInitializeSSL()
        return RTCPeerConnectionFactory()
    }()
    private static let none = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)

    var onState: ((RTCPeerConnectionState) -> Void)?
    var onBye: (() -> Void)?
    private var connection: RTCPeerConnection!
    private var channel: RTCDataChannel?
    private let track: RTCAudioTrack
    private var relay = false

    static func prepareAudio() {
        // Terminé avant de rendre la main : le système ouvre le micro juste après.
        AppAudio.queue.sync { try? AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP]) }
    }

    init(servers: [JSON]) throws {
        track = Self.factory.audioTrack(with: Self.factory.audioSource(with: Self.none), trackId: "micro")
        super.init()
        let config = RTCConfiguration()
        config.sdpSemantics = .unifiedPlan
        config.iceServers = servers.map { s in
            let urls = (s["urls"] as? [String]) ?? [s.s("urls")]
            return s.has("username") ? RTCIceServer(urlStrings: urls, username: s.s("username"), credential: s.s("credential")) : RTCIceServer(urlStrings: urls)
        }
        guard let pc = Self.factory.peerConnection(with: config, constraints: Self.none, delegate: self) else { throw NativeError(message: "Appel impossible") }
        connection = pc
        relay = config.iceServers.contains { $0.urlStrings.contains { $0.hasPrefix("turn") } }
        pc.add(track, streamIds: ["appel"])
    }

    func offer() async throws -> String {
        channel = connection.dataChannel(forLabel: "fin", configuration: RTCDataChannelConfiguration())
        channel?.delegate = self
        let sdp: RTCSessionDescription = try await withCheckedThrowingContinuation { done in
            connection.offer(for: Self.none) { sdp, error in
                if let sdp { done.resume(returning: sdp) } else { done.resume(throwing: error ?? NativeError(message: "Appel impossible")) }
            }
        }
        return try await local(sdp, tenths: 50)
    }

    func answer(_ offer: String) async throws -> String {
        try await remote(RTCSessionDescription(type: .offer, sdp: offer))
        let sdp: RTCSessionDescription = try await withCheckedThrowingContinuation { done in
            connection.answer(for: Self.none) { sdp, error in
                if let sdp { done.resume(returning: sdp) } else { done.resume(throwing: error ?? NativeError(message: "Appel impossible")) }
            }
        }
        return try await local(sdp, tenths: 30)
    }

    func accept(_ answer: String) async throws { try await remote(RTCSessionDescription(type: .answer, sdp: answer)) }

    private func remote(_ sdp: RTCSessionDescription) async throws {
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            connection.setRemoteDescription(sdp) { error in
                if let error { done.resume(throwing: error) } else { done.resume() }
            }
        }
    }

    private func local(_ sdp: RTCSessionDescription, tenths: Int) async throws -> String {
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            connection.setLocalDescription(sdp) { error in
                if let error { done.resume(throwing: error) } else { done.resume() }
            }
        }
        // On part dès que l'adresse utile est là : relais s'il existe, sinon adresse publique.
        for i in 0..<tenths {
            if connection.iceGatheringState == .complete { break }
            if i >= 3, connection.localDescription?.sdp.contains(relay ? " typ relay" : " typ srflx") == true {
                try await Task.sleep(nanoseconds: 150_000_000)
                break
            }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        return connection.localDescription?.sdp ?? sdp.sdp
    }

    func mute(_ on: Bool) { track.isEnabled = !on }
    func bye() {
        if let channel, channel.readyState == .open { channel.sendData(RTCDataBuffer(data: Data("bye".utf8), isBinary: false)) }
    }
    func close() { onState = nil; onBye = nil; connection.close() }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCPeerConnectionState) { onState?(newState) }
    func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) { channel = dataChannel; dataChannel.delegate = self }
    func dataChannel(_ dataChannel: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {
        if String(data: buffer.data, encoding: .utf8) == "bye" { onBye?() }
    }
    func dataChannelDidChangeState(_ dataChannel: RTCDataChannel) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
}
