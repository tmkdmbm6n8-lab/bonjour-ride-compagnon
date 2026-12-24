import SwiftUI
import UIKit

// MARK: - Chargement : la flèche StrasDrive monte la route du logo

/// Avancement affiché. La flèche suit les vraies étapes et continue d'avancer doucement entre deux.
final class StartupProgress {
    /// Position de la flèche sur l'image de lancement d'iOS : l'animation part exactement de là.
    static let start = 50.0 / 480.0
    private(set) var shown = StartupProgress.start
    private var goal = 0.25
    private var finishing = false
    private var last: Date?
    var onEnd: (() -> Void)?

    func reset(to value: Double) { shown = value; goal = value; finishing = false; last = nil }
    func advance(to value: Double) { goal = max(goal, value) }
    func finish() { finishing = true; goal = 1 }

    func step(_ now: Date) -> Double {
        let dt = min(max(now.timeIntervalSince(last ?? now), 0), 0.1)
        last = now
        if finishing {
            shown = min(1, shown + max(1.8 * dt, (1 - shown) * 5 * dt))
            if shown >= 1, let end = onEnd { onEnd = nil; DispatchQueue.main.async(execute: end) }
        } else {
            goal = min(0.94, goal + 0.03 * dt)
            shown += (max(goal, shown) - shown) * (1 - exp(-3 * dt))
        }
        return shown
    }
}

/// Même dessin que le logo (repère 48 × 48) : deux arcs de 240°, parcourus du bas vers le haut.
struct StartupRoadView: View {
    let progress: StartupProgress

    var body: some View {
        TimelineView(.animation) { time in
            Canvas { g, size in draw(&g, size.width / 48, progress.step(time.date)) }
        }
        .frame(width: 128, height: 128)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.black)
        .ignoresSafeArea()
        .accessibilityElement()
        .accessibilityLabel("Chargement de StrasDrive")
    }

    private static func color(_ hex: UInt32) -> Color {
        Color(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255)
    }

    /// Point de la route et direction de la flèche, en radians.
    private static func place(_ p: Double) -> (CGPoint, Double) {
        let d = p * 480, low = d <= 240
        let a = (low ? 150 - d : 90 + d - 240) * .pi / 180
        let turn: Double = low ? -1 : 1
        return (CGPoint(x: 24 + 6 * cos(a), y: (low ? 30 : 18) + 6 * sin(a)), atan2(turn * cos(a), -turn * sin(a)) + .pi / 2)
    }

    private static func road(_ from: Double, _ to: Double) -> Path {
        var path = Path()
        let steps = max(2, Int(abs(to - from) * 120))
        for i in 0...steps {
            let point = place(from + (to - from) * Double(i) / Double(steps)).0
            if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
        }
        return path
    }

    private func draw(_ g: inout GraphicsContext, _ scale: CGFloat, _ p: Double) {
        g.scaleBy(x: scale, y: scale)
        g.stroke(Self.road(0, 1), with: .linearGradient(Gradient(colors: [Self.color(0xFAFAF9), Self.color(0xE7E5E4)]), startPoint: CGPoint(x: 14, y: 8), endPoint: CGPoint(x: 34, y: 40)),
                 style: StrokeStyle(lineWidth: 8, lineCap: .round, lineJoin: .round))
        // Pointillés sur toute la route, jusqu’en bas : la flèche avance dessus.
        g.stroke(Self.road(1, 0), with: .color(Self.color(0x44403C)), style: StrokeStyle(lineWidth: 1.2, lineCap: .round, dash: [2.2, 2.4]))

        let (point, angle) = Self.place(p)
        g.translateBy(x: point.x, y: point.y)
        g.rotate(by: .radians(angle))
        var arrow = Path()
        arrow.addLines([CGPoint(x: 0, y: -3.5), CGPoint(x: 2.9, y: 3), CGPoint(x: 0, y: 1.5), CGPoint(x: -2.9, y: 3)])
        arrow.closeSubpath()
        g.fill(arrow, with: .linearGradient(Gradient(colors: [Self.color(0xEAB308), Self.color(0xA16207)]), startPoint: CGPoint(x: 0, y: -3.5), endPoint: CGPoint(x: 0, y: 3)))
        g.stroke(arrow, with: .color(Self.color(0x0C0A09)), style: StrokeStyle(lineWidth: 0.7, lineJoin: .round))
    }
}

/// Un seul écran, au-dessus de tous les autres, jusqu'à ce que le bon écran soit vraiment prêt :
/// connexion, accueil, ou carte de la course en cours. Aucun écran intermédiaire n'est visible.
@MainActor
final class StartupCover {
    static let shared = StartupCover()
    let progress = StartupProgress()
    private var window: UIWindow?
    private var turn = 0
    /// Attente discrète (petit rond) : jamais la route du logo, réservée au lancement de l'app.
    private var quiet = false

    private final class Wait: UIViewController {
        override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    }

    private final class Host: UIHostingController<StartupRoadView> {
        override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    }

    func show(in given: UIWindowScene? = nil, from value: Double = StartupProgress.start) {
        guard window == nil else { return }
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard let scene = given ?? scenes.first(where: { $0.activationState == .foregroundActive }) else { return }
        progress.reset(to: value)
        let host = Host(rootView: StartupRoadView(progress: progress))
        host.view.backgroundColor = .black
        let cover = UIWindow(windowScene: scene)
        cover.windowLevel = .normal + 1
        cover.rootViewController = host
        cover.isHidden = false
        window = cover
        turn += 1
        let mine = turn
        // Réseau très lent : on ne bloque jamais l'app.
        Task {
            try? await Task.sleep(nanoseconds: 12_000_000_000)
            if mine == turn { finish() }
        }
    }

    /// Garde l'écran tel qu'il est, avec un petit rond qui tourne, pendant que la navigation se prépare dessous.
    /// `spinner` : place du rond dans la fenêtre de course ; sans elle, fond noir et rond au centre.
    func hold(spinner: CGRect? = nil) {
        guard window == nil else { return }
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else { return }
        let wait = Wait()
        wait.view.backgroundColor = .black
        let bounds = scene.coordinateSpace.bounds
        let ring = UIActivityIndicatorView(style: .medium)
        ring.color = .white
        ring.center = CGPoint(x: bounds.midX, y: bounds.midY)
        if let spinner = spinner, let shot = (scene.windows.first { $0.isKeyWindow } ?? scene.windows.first)?.snapshotView(afterScreenUpdates: false) {
            wait.view.addSubview(shot)
            // Le rond de l'image est figé : il est recouvert par un vrai.
            let patch = UIView(frame: spinner.insetBy(dx: -4, dy: -4))
            patch.backgroundColor = UIColor(red: 0x14 / 255, green: 0x14 / 255, blue: 0x16 / 255, alpha: 1)
            wait.view.addSubview(patch)
            ring.center = CGPoint(x: spinner.midX, y: spinner.midY)
        }
        wait.view.addSubview(ring)
        ring.startAnimating()
        let cover = UIWindow(windowScene: scene)
        cover.windowLevel = .normal + 1
        cover.rootViewController = wait
        cover.isHidden = false
        window = cover
        quiet = true
        turn += 1
        let mine = turn
        Task {
            try? await Task.sleep(nanoseconds: 12_000_000_000)
            if mine == turn { finish() }
        }
    }

    var visible: Bool { window != nil }

    func advance(to value: Double) { progress.advance(to: value) }

    func finish() {
        if quiet, let cover = window {
            quiet = false; window = nil
            UIView.animate(withDuration: 0.25, animations: { cover.alpha = 0 }) { _ in cover.isHidden = true; cover.rootViewController = nil }
            return
        }
        guard let cover = window, progress.onEnd == nil else { return }
        let mine = turn
        let leave = { [weak self] in
            guard let self, self.turn == mine, self.window === cover else { return }
            self.window = nil
            UIView.animate(withDuration: 0.25, animations: { cover.alpha = 0 }) { _ in cover.isHidden = true; cover.rootViewController = nil }
        }
        progress.onEnd = leave
        progress.finish()
        // En arrière-plan l'animation ne tourne pas : l'écran part quand même.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
            guard let self, self.turn == mine, self.window === cover else { return }
            self.progress.onEnd = nil
            leave()
        }
    }
}
