import Foundation
import AVFoundation
import UIKit

/// Sons de l'app : mêmes mélodies que le site (synthétisées, sans fichier audio).
enum NativeSound {
    // [fréquence Hz, début s, durée s, (glissando)]
    private static let melodies: [String: [[Double]]] = [
        "ui-click": [[240, 0, 0.32, 0.45]],
        "offer-accepted": [[440, 0, 0.7], [660, 0.08, 0.7]],
        "offer-dismissed": [[110, 0, 0.35], [220, 0.12, 0.4]],
        "driver-online": [[261.63, 0, 0.7], [392, 0.15, 0.7], [523.25, 0.30, 0.7], [659.25, 0.45, 0.9]],
        "driver-offline": [[659.25, 0, 0.7], [523.25, 0.15, 0.7], [392, 0.30, 0.7], [261.63, 0.45, 0.9]],
        "offer": [[110, 0, 0.55], [165, 0.15, 0.55], [262, 0.30, 0.55], [440, 0.45, 0.35]],
        "reservation-offer": [[98, 0, 0.55], [147, 0.15, 0.55], [233.4, 0.30, 0.55], [392, 0.45, 0.35]],
        "destination-offer": [[138.59, 0, 0.55], [207.89, 0.15, 0.55], [330.1, 0.30, 0.55], [554.37, 0.45, 0.35]],
        "driver-found": [[349, 0, 0.7], [523, 0.12, 0.85]],
        "arrived": [[349, 0, 0.7], [523, 0.12, 0.7], [659, 0.36, 0.85]],
        "started": [[262, 0, 0.55], [349, 0.12, 0.55], [523, 0.24, 0.85]],
        "message": [[440, 0, 0.15], [660, 0.06, 0.32]],
        "cancelled": [[440, 0, 0.18], [349, 0.14, 0.18], [174.5, 0.28, 0.55]],
        "completed": [[196, 0, 0.8], [392, 0.1, 0.8], [294, 0.35, 1]],
    ]

    private static let rate = 44100.0
    // Lus et modifiés seulement dans `AppAudio.queue`.
    private static var cache: [String: Data] = [:]
    private static var players: [AVAudioPlayer] = []

    static func play(_ kind: String) {
        // Calcul du son et réglages hors du fil de l'écran : aucun à-coup quand un son part.
        AppAudio.queue.async {
            guard let data = wav(for: kind) else { return }
            let session = AVAudioSession.sharedInstance()
            if !callInProgress {
                if session.category != .playback { try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers]) }
                try? session.setActive(true)
            }
            guard let player = try? AVAudioPlayer(data: data) else { return }
            player.volume = 1
            players.removeAll { !$0.isPlaying }
            players.append(player)
            player.play()
            DispatchQueue.main.async { vibrate(kind) }
        }
    }

    @MainActor private static func vibrate(_ kind: String) {
        switch kind {
        case "offer", "reservation-offer", "destination-offer": UINotificationFeedbackGenerator().notificationOccurred(.warning)
        case "driver-found", "arrived": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "cancelled": UINotificationFeedbackGenerator().notificationOccurred(.error)
        case "message": UIImpactFeedbackGenerator(style: .light).impactOccurred()
        default: break
        }
    }

    /// Sonne en boucle (demande de course entrante) jusqu'à l'appel de la fonction renvoyée.
    static func ring(_ kind: String) -> () -> Void {
        play(kind)
        let timer = Timer.scheduledTimer(withTimeInterval: 2.99, repeats: true) { _ in play(kind) }
        return {
            timer.invalidate()
            AppAudio.queue.async { players.forEach { $0.stop() }; players.removeAll() }
        }
    }

    // MARK: Synthèse

    private static func wav(for kind: String) -> Data? {
        if let cached = cache[kind] { return cached }
        guard let melody = melodies[kind] else { return nil }
        let total = (melody.map { $0[1] + $0[2] }.max() ?? 1) + 1.8
        var samples = [Double](repeating: 0, count: Int(total * rate))

        // Une voix : sinus à enveloppe exponentielle (attaque puis extinction), comme WebAudio.
        func voice(freq: Double, at: Double, dur: Double, amp: Double, attack: Double, glide: Double = 1, glideTime: Double = 0.12, hold: Double? = nil) {
            let start = Int(at * rate), count = Int((dur + 0.03) * rate)
            guard start >= 0, start + count < samples.count, amp > 0.00002 else { return }
            let floor = 0.00001
            var phase = 0.0
            for i in 0..<count {
                let t = Double(i) / rate
                var g: Double
                if t < attack { g = floor * pow(amp / floor, t / attack) }
                else if let hold = hold, t < dur * 0.45 {
                    g = amp * pow(hold, (t - attack) / max(0.001, dur * 0.45 - attack))
                } else if t < dur {
                    let from = hold != nil ? amp * hold! : amp
                    let t0 = hold != nil ? dur * 0.45 : attack
                    g = from * pow(floor / from, (t - t0) / max(0.001, dur - t0))
                } else { g = 0 }
                var f = freq
                if glide != 1 {
                    let span = min(glideTime, dur * 0.6)
                    f = t < span ? freq * glide * pow(1 / glide, t / span) : freq
                }
                phase += 2 * Double.pi * f / rate
                samples[start + i] += sin(phase) * g
            }
        }

        let softKinds: Set<String> = ["driver-found", "arrived", "started", "cancelled", "message", "completed", "ui-click"]
        let alertKinds: Set<String> = ["offer", "destination-offer", "reservation-offer"]
        var gain = 1.0

        if softKinds.contains(kind) {
            let click = kind == "ui-click", msg = kind == "message", deep = kind == "cancelled" || kind == "completed"
            gain = (click || msg ? 1.8 : 1.65) * (click ? 0.5 : 1)
            let layers: [(Double, Double)] = click ? [(1, 0.2), (0.5, 0.07)] : msg ? [(1, 0.19), (0.5, 0.12), (2, 0.025)]
                : deep ? [(1, 0.18), (0.5, 0.12), (2, 0.025)] : [(1, 0.16), (0.5, 0.075), (2, 0.025), (1.5, 0.025)]
            let attack = click ? 0.02 : msg ? 0.008 : deep ? 0.025 : 0.035
            func note(_ f: Double, _ a: Double, _ d: Double, _ glide: Double = 1, _ vol: Double = 1) {
                for (h, amp) in layers { voice(freq: f * h, at: a, dur: d, amp: amp * vol, attack: attack, glide: glide) }
            }
            for n in melody { note(n[0], n[1], n[2], n.count > 3 ? n[3] : 1) }
            if !click && !msg, let last = melody.last {
                note(last[0], last[1] + 0.33, last[2], 1, kind == "cancelled" ? 0.05 : 0.08)
                if kind != "cancelled" { note(last[0], last[1] + 0.66, last[2], 1, 0.008) }
            }
        } else if kind == "offer-accepted" || kind == "offer-dismissed" {
            gain = 0.95
            let zen = kind == "offer-accepted"
            for n in melody {
                let f = n[0], a = n[1], d = n[2]
                voice(freq: f, at: a, dur: d, amp: 0.38, attack: 0.012, glide: zen ? 1 : 1.5, hold: 0.35)
                voice(freq: f * 0.5, at: a, dur: d, amp: 0.15, attack: 0.012, hold: 0.35)
                voice(freq: f * 2, at: a, dur: d * 0.65, amp: 0.09, attack: 0.012, hold: 0.35)
                if zen { voice(freq: f * 1.5, at: a, dur: d * 0.8, amp: 0.08, attack: 0.012, hold: 0.35) }
            }
        } else if alertKinds.contains(kind) {
            gain = 0.85 * 4
            let layers: [(Double, Double)] = [(1, 0.16), (0.5, 0.07), (2, 0.035), (1.5, 0.025)]
            func note(_ f: Double, _ at: Double, _ vol: Double, _ dur: Double) {
                for (h, v) in layers { voice(freq: f * h, at: at, dur: dur, amp: v * vol, attack: 0.015) }
            }
            for n in melody { note(n[0], n[1], 1, n[2]) }
            if let last = melody.last {
                for i in 0..<3 { note(last[0], 0.45 + Double(i + 1) * 0.33, (kind == "destination-offer" ? 0.12 : 0.08) * pow(0.1, Double(i)), 0.35) }
            }
        } else if kind == "driver-online" || kind == "driver-offline" {
            gain = 3
            let layers: [(Double, Double)] = [(1, 0.12), (2, 0.025), (0.5, 0.045)]
            func note(_ f: Double, _ at: Double, _ dur: Double, _ vol: Double = 1) {
                for (h, g) in layers { voice(freq: f * h, at: at, dur: dur, amp: max(0.00011, g * vol), attack: 0.035) }
            }
            for n in melody { note(n[0], n[1], n[2]) }
            note(kind == "driver-online" ? 659.25 : 261.63, 0.78, 0.9, 0.04)
        }

        // Écrêtage doux (limiteur) puis conversion 16 bits.
        var pcm = [Int16](repeating: 0, count: samples.count)
        for i in 0..<samples.count {
            let x = samples[i] * gain
            let a = abs(x)
            let y = a <= 0.8 ? a : 0.8 + 0.15 * tanh((a - 0.8) / 0.15)
            pcm[i] = Int16(max(-1, min(1, (x < 0 ? -y : y))) * 32000)
        }
        var data = Data()
        func put<T: FixedWidthInteger>(_ v: T) { var le = v.littleEndian; withUnsafeBytes(of: &le) { data.append(contentsOf: $0) } }
        let bytes = pcm.count * 2
        data.append("RIFF".data(using: .ascii)!); put(UInt32(36 + bytes)); data.append("WAVE".data(using: .ascii)!)
        data.append("fmt ".data(using: .ascii)!); put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
        put(UInt32(rate)); put(UInt32(rate) * 2); put(UInt16(2)); put(UInt16(16))
        data.append("data".data(using: .ascii)!); put(UInt32(bytes))
        for s in pcm { put(s) }
        cache[kind] = data
        return data
    }
}
