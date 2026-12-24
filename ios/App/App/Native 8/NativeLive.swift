import Foundation

/// Canal temps réel (Supabase Realtime, protocole Phoenix) : le serveur réveille l'appli dès qu'une
/// offre, un changement de course ou un message la concerne, comme Uber, au lieu que le téléphone
/// interroge le serveur toutes les 2,5 s. Les messages ne contiennent que des identifiants ; les
/// détails sont relus par l'API authentifiée. Sans canal, l'appli garde son rythme historique.
@MainActor
final class NativeLive {
    static let shared = NativeLive()

    /// Vrai quand le canal est rejoint : l'appli peut ralentir ses vérifications.
    private(set) var ready = false
    /// Appelé quand la voiture de la course en cours bouge (latitude, longitude, cap).
    var onCarMoved: ((Double, Double, Double?) -> Void)?
    /// Augmente à chaque message reçu : `waitFor` s'arrête dès qu'il change.
    private var generation = 0
    private var loop: Task<Void, Never>?
    private var socket: URLSessionWebSocketTask?
    private var ref = 0

    func start() {
        guard loop == nil else { return }
        loop = Task { [weak self] in
            var backoff: Double = 2
            while !Task.isCancelled {
                guard let self else { return }
                let opened = await self.connectAndListen()
                self.ready = false
                backoff = opened ? 2 : min(backoff * 2, 60)
                try? await Task.sleep(nanoseconds: UInt64(backoff * 1_000_000_000))
            }
        }
    }

    func stop() {
        loop?.cancel(); loop = nil
        socket?.cancel(with: .normalClosure, reason: nil); socket = nil
        ready = false
    }

    /// Réveil local (après une action de l'utilisateur, par exemple).
    func poke() { generation += 1 }

    /// Attend un message du serveur ou la fin du délai (en secondes).
    func waitFor(_ seconds: Double) async {
        let start = generation
        let end = Date().addingTimeInterval(max(0.2, seconds))
        while !Task.isCancelled && generation == start && Date() < end {
            try? await Task.sleep(nanoseconds: 200_000_000)
        }
    }

    /// Délai avant la prochaine vérification (mêmes règles que le site, src/lib/live-poll.js).
    func nextDelay(view: String, status: String?, nextAt: Date?) -> Double {
        guard ready else { return 2.5 }
        var delay: Double = 60
        // En course, la position de la voiture et chaque changement arrivent par le canal : secours seulement.
        if let status, ["accepted", "arrived", "in_progress"].contains(status) { delay = view == "driver" ? 30 : 20 }
        if let nextAt { delay = min(delay, max(0.5, nextAt.timeIntervalSinceNow + 0.3)) }
        return delay
    }

    private func connectAndListen() async -> Bool {
        guard let res = try? await NativeAPI.shared.call("GET", "/users/me/live") else { return false }
        let conf = res.o("realtime")
        let base = conf.s("url"), key = conf.s("key"), topic = conf.s("topic")
        guard !base.isEmpty, !key.isEmpty, !topic.isEmpty,
              let url = URL(string: base.replacingOccurrences(of: "https://", with: "wss://") + "/realtime/v1/websocket?apikey=\(key)&vsn=1.0.0")
        else { return false }
        let ws = URLSession.shared.webSocketTask(with: url)
        socket = ws
        ws.resume()
        ref += 1
        let joinRef = String(ref)
        let config: JSON = ["broadcast": ["self": false, "ack": false], "presence": ["key": ""], "private": false]
        send(ws, topic: "realtime:\(topic)", event: "phx_join", payload: ["config": config], ref: joinRef)
        let heartbeat = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 25_000_000_000)
                guard let self else { return }
                self.ref += 1
                self.send(ws, topic: "phoenix", event: "heartbeat", payload: [:], ref: String(self.ref))
            }
        }
        var opened = false
        while !Task.isCancelled {
            guard let message = try? await ws.receive() else { break }
            guard case .string(let text) = message, let data = text.data(using: .utf8),
                  let m = (try? JSONSerialization.jsonObject(with: data)) as? JSON else { continue }
            switch m.s("event") {
            case "phx_reply" where m.s("ref") == joinRef:
                ready = m.o("payload").s("status") == "ok"
                AppLog.log("canal temps réel \(ready ? "ouvert" : "refusé")")
                if ready { opened = true; generation += 1 } else { ws.cancel(with: .normalClosure, reason: nil) }
            case "broadcast":
                let inner = m.o("payload"), p = inner.o("payload")
                // Position de la voiture : la carte du client bouge sans redemander la course au serveur.
                if inner.s("event") == "loc", let lat = p["lat"] as? Double, let lng = p["lng"] as? Double {
                    onCarMoved?(lat, lng, p["heading"] as? Double)
                } else {
                    if inner.s("event") == "tip" { NotificationCenter.default.post(name: .strasDriveTip, object: p) }
                    generation += 1
                }
            case "phx_error", "phx_close":
                ws.cancel(with: .normalClosure, reason: nil)
            default:
                break
            }
        }
        heartbeat.cancel()
        if socket === ws { socket = nil }
        ready = false
        return opened
    }

    private func send(_ ws: URLSessionWebSocketTask, topic: String, event: String, payload: JSON, ref: String) {
        let body: JSON = ["topic": topic, "event": event, "payload": payload, "ref": ref]
        guard let data = try? JSONSerialization.data(withJSONObject: body), let text = String(data: data, encoding: .utf8) else { return }
        ws.send(.string(text)) { _ in }
    }
}

/// Date ISO renvoyée par l'API, ou nil.
func isoDate(_ value: String) -> Date? {
    guard !value.isEmpty else { return nil }
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let d = f.date(from: value) { return d }
    f.formatOptions = [.withInternetDateTime]
    return f.date(from: value)
}
