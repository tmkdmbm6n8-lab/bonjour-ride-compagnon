
import SwiftUI
import UIKit
import MapKit
import MapboxMaps

// MARK: - Carte Mapbox (même style sombre que le site : mapbox/dark-v11)

struct MapPane: UIViewRepresentable {
    var pins: [MapPin]
    var follow: Bool = true
    var online: Bool = false
    var isClient: Bool = true
    /// Ligne blanche vers la destination du Mode Destination.
    var route: [CLLocationCoordinate2D] = []
    @ObservedObject var location = NativeLocation.shared

    func makeUIView(context: Context) -> MapView {
        let center = NativeLocation.shared.last?.coordinate ?? CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521)
        let options = MapInitOptions(cameraOptions: CameraOptions(center: center, zoom: 15.2), styleURI: .dark)
        let map = MapView(frame: .zero, mapInitOptions: options)
        map.ornaments.options.scaleBar.visibility = .hidden
        map.ornaments.options.compass.visibility = .hidden

        // Logo Mapbox et « i » hors de l'écran sur toutes les cartes.
        map.ornaments.options.logo.margins = CGPoint(x: -9999, y: -9999)
        map.ornaments.options.attributionButton.margins = CGPoint(x: -9999, y: -9999)

        map.location.options.puckBearingEnabled = true
        context.coordinator.lines = map.annotations.makePolylineAnnotationManager()
        context.coordinator.lines?.lineCap = .round
        context.coordinator.manager = map.annotations.makePointAnnotationManager()
        Self.applyPuck(map, online: online, isClient: isClient)
        context.coordinator.online = online
        if !isClient {
            // Un doigt sur la carte met le suivi en pause ; il reprend tout seul 6 s après.
            let c = context.coordinator
            c.map = map
            let touch = ScrollLockGesture(target: nil, action: nil)
            touch.delegate = c
            touch.onTouch = { [weak c] in c?.pauseFollow() }
            map.addGestureRecognizer(touch)
            if online { c.follow() }
        }
        return map
    }

    func updateUIView(_ map: MapView, context: Context) {
        let c = context.coordinator
        c.draw(route, from: location.last?.coordinate)
        if c.online != online {
            Self.applyPuck(map, online: online, isClient: isClient); c.online = online
            if !online { c.stopFollow() }
            if !isClient && online {
                c.centered = true
                c.follow()
            } else if let here = location.last?.coordinate, pins.isEmpty {
                let target = CameraOptions(center: here, padding: UIEdgeInsets.zero, zoom: online ? CGFloat(16) : CGFloat(13), bearing: 0, pitch: 0)
                let seconds: TimeInterval = online ? 1.4 : 0.65
                _ = map.camera.ease(to: target, duration: seconds, curve: .easeInOut, completion: nil)
            }
        }
        let here = location.last?.coordinate
        if pins.isEmpty {
            c.manager?.annotations = []
            if follow, !c.centered, !c.following, let here = here {
                c.centered = true
                map.mapboxMap.setCamera(to: CameraOptions(center: here, zoom: 15.2))
            }
            return
        }
        let key = pins.map { "\($0.coordinate.latitude),\($0.coordinate.longitude)" }.joined(separator: "|") + (here == nil ? "" : "h")
        c.manager?.annotations = pins.map { pin in
            var a = PointAnnotation(coordinate: pin.coordinate)
            a.image = .init(image: Self.pinImage(pin.tint), name: "pin-\(pin.tint.hash)")
            return a
        }
        guard follow, key != c.pinKey else { return }
        c.pinKey = key
        var coords = pins.map { $0.coordinate }
        if let here = here { coords.append(here) }
        let lats = coords.map { $0.latitude }, lngs = coords.map { $0.longitude }
        let center = CLLocationCoordinate2D(latitude: (lats.min()! + lats.max()!) / 2, longitude: (lngs.min()! + lngs.max()!) / 2)
        let span = max(lngs.max()! - lngs.min()!, (lats.max()! - lats.min()!) * 1.6, 0.003)
        let zoom = max(3.0, min(16.0, log2(360.0 / (span * 1.9))))
        map.mapboxMap.setCamera(to: CameraOptions(center: center, zoom: CGFloat(zoom)))
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var manager: PointAnnotationManager?
        var lines: PolylineAnnotationManager?
        private var smooth: [CLLocationCoordinate2D] = []
        private var routeKey = ""
        private var drawnAt = Date.distantPast

        func draw(_ route: [CLLocationCoordinate2D], from here: CLLocationCoordinate2D?) {
            let key = route.isEmpty ? "" : "\(route.count)|\(route[route.count - 1].latitude)"
            if key != routeKey { routeKey = key; smooth = RouteInk.rounded(route); drawnAt = .distantPast; if key.isEmpty { lines?.annotations = [] } }
            guard !smooth.isEmpty, Date().timeIntervalSince(drawnAt) > 1 else { return }
            drawnAt = Date()
            lines?.annotations = RouteInk.lines(here.map { RouteInk.ahead(smooth, from: $0) } ?? smooth, width: 4.5)
        }
        var centered = false
        var pinKey = ""
        var online = false
        var following = false
        weak var map: MapView?
        private var resume: DispatchWorkItem?

        /// En ligne : la carte avance et tourne avec la voiture, la route toujours vers le haut.
        func follow() {
            resume?.cancel()
            guard let map = map else { return }
            following = true
            // La flèche se place sous le milieu de l'écran, pour voir plus loin devant.
            let ahead = UIEdgeInsets(top: UIScreen.main.bounds.height * 0.2, left: 0, bottom: 0, right: 0)
            let options = FollowPuckViewportStateOptions(padding: ahead, zoom: CGFloat(16.4), bearing: .course, pitch: CGFloat(0))
            map.viewport.transition(to: map.viewport.makeFollowPuckViewportState(options: options))
        }

        func stopFollow() {
            resume?.cancel()
            guard following, let map = map else { return }
            following = false
            map.viewport.idle()
        }

        func pauseFollow() {
            guard following else { return }
            resume?.cancel()
            let work = DispatchWorkItem { [weak self] in
                guard let self = self, self.following else { return }
                self.follow()
            }
            resume = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 6, execute: work)
        }

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }

    private static func applyPuck(_ map: MapView, online: Bool, isClient: Bool) {
        // Chauffeur hors ligne : rien sur la carte.
        if !isClient && !online { map.location.options.puckType = nil; return }
        map.location.options.puckBearing = .course
        let image = online ? arrowImage() : personImage()
        // Hors ligne : la silhouette reste toujours droite (aucune rotation selon le cap).
        map.location.options.puckBearingEnabled = online
        map.location.options.puckType = .puck2D(Puck2DConfiguration(topImage: image, bearingImage: online ? image : nil, scale: .constant(1.0)))
    }

    /// Flèche blanche dans un rond noir (chauffeur en ligne), la même que dans le guidage.
    private static func arrowImage() -> UIImage {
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

    /// Bonhomme blanc, sans rond (hors ligne).
    private static func personImage() -> UIImage { MapMark.person(.white) }

    private static func pinImage(_ tint: UIColor) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 34, height: 34)).image { _ in
            let dot = UIBezierPath(ovalIn: CGRect(x: 4, y: 4, width: 26, height: 26))
            tint.setFill(); dot.fill()
            UIColor.white.setStroke(); dot.lineWidth = 3; dot.stroke()
        }
    }
}

/// Ligne GPS : nette près de la voiture, douce au loin, virages arrondis.
enum RouteInk {
    private static let k = 111_320.0
    private static func meters(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D) -> Double {
        let x = (b.longitude - a.longitude) * k * cos(a.latitude * .pi / 180), y = (b.latitude - a.latitude) * 110_540
        return (x * x + y * y).squareRoot()
    }
    private static func mix(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D, _ t: Double) -> CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: a.latitude + (b.latitude - a.latitude) * t, longitude: a.longitude + (b.longitude - a.longitude) * t)
    }

    static func color(_ t: Double) -> UIColor {
        let stops: [(Double, Double, Double, Double)] = [(0, 255, 255, 255), (0.45, 213, 215, 220), (1, 108, 111, 120)]
        let hi = t <= 0.45 ? 1 : 2
        let a = stops[hi - 1], b = stops[hi]
        let f = max(0, min(1, (t - a.0) / (b.0 - a.0)))
        func part(_ from: Double, _ to: Double) -> CGFloat { CGFloat((from + (to - from) * f) / 255) }
        return UIColor(red: part(a.1, b.1), green: part(a.2, b.2), blue: part(a.3, b.3), alpha: 1)
    }

    /// Arrondit les virages : la courbe quitte la route d'au plus quelques mètres.
    static func rounded(_ p: [CLLocationCoordinate2D], radius: Double = 9) -> [CLLocationCoordinate2D] {
        guard p.count > 2 else { return p }
        var out: [CLLocationCoordinate2D] = [p[0]]
        for i in 1..<(p.count - 1) {
            let before = p[i - 1], corner = p[i], after = p[i + 1]
            let l1 = meters(corner, before), l2 = meters(corner, after)
            if l1 == 0 || l2 == 0 { continue }
            let from = mix(corner, before, min(radius, l1 / 2) / l1), to = mix(corner, after, min(radius, l2 / 2) / l2)
            // Presque tout droit : rien à arrondir.
            if meters(mix(from, to, 0.5), corner) < 0.4 { out.append(corner); continue }
            for s in 0...6 {
                let t = Double(s) / 6
                out.append(mix(mix(from, corner, t), mix(corner, to, t), t))
            }
        }
        out.append(p[p.count - 1])
        return out
    }

    /// Ce qui reste du trajet devant la voiture (le trajet entier si elle roule ailleurs).
    static func ahead(_ p: [CLLocationCoordinate2D], from car: CLLocationCoordinate2D) -> [CLLocationCoordinate2D] {
        guard p.count > 1 else { return p }
        let kx = k * cos(car.latitude * .pi / 180), ky = 110_540.0
        var best = Double.infinity, index = 0, point = p[0]
        for i in 0..<(p.count - 1) {
            let ax = (p[i].longitude - car.longitude) * kx, ay = (p[i].latitude - car.latitude) * ky
            let dx = (p[i + 1].longitude - p[i].longitude) * kx, dy = (p[i + 1].latitude - p[i].latitude) * ky
            let len = dx * dx + dy * dy
            let t = len > 0 ? max(0, min(1, -(ax * dx + ay * dy) / len)) : 0
            let x = ax + t * dx, y = ay + t * dy
            let d = (x * x + y * y).squareRoot()
            if d < best { best = d; index = i; point = mix(p[i], p[i + 1], t) }
        }
        return best < 40 ? [point] + Array(p[(index + 1)...]) : p
    }

    private static func place(_ p: [CLLocationCoordinate2D], _ c: CLLocationCoordinate2D) -> (index: Int, t: Double, away: Double)? {
        guard p.count > 1 else { return nil }
        var best = (index: 0, t: 0.0, away: Double.infinity)
        for i in 0..<(p.count - 1) {
            let kx = k * cos(c.latitude * .pi / 180), ky = 110_540.0
            let ax = (p[i].longitude - c.longitude) * kx, ay = (p[i].latitude - c.latitude) * ky
            let dx = (p[i + 1].longitude - p[i].longitude) * kx, dy = (p[i + 1].latitude - p[i].latitude) * ky
            let len = dx * dx + dy * dy
            let t = len > 0 ? max(0, min(1, -(ax * dx + ay * dy) / len)) : 0
            let x = ax + t * dx, y = ay + t * dy
            let away = (x * x + y * y).squareRoot()
            if away < best.away { best = (index: i, t: t, away: away) }
        }
        return best
    }

    /// Chemin de la voiture entre deux positions : le long du trajet, pour suivre les virages. nil si elle roule ailleurs.
    static func between(_ p: [CLLocationCoordinate2D], _ from: CLLocationCoordinate2D, _ to: CLLocationCoordinate2D) -> [CLLocationCoordinate2D]? {
        guard let a = place(p, from), let b = place(p, to), a.away < 30, b.away < 30,
              b.index > a.index || (b.index == a.index && b.t >= a.t) else { return nil }
        let inside = b.index > a.index ? Array(p[(a.index + 1)...b.index]) : []
        let path = [from] + inside + [to]
        return length(path) <= meters(from, to) * 1.8 + 40 ? path : nil
    }

    private static func length(_ p: [CLLocationCoordinate2D]) -> Double {
        var total = 0.0
        for i in 1..<max(1, p.count) { total += meters(p[i - 1], p[i]) }
        return total
    }

    /// Ce qui reste du chemin quand la voiture en a fait la part `t` : le premier point est la voiture.
    static func walk(_ p: [CLLocationCoordinate2D], _ t: Double) -> [CLLocationCoordinate2D] {
        guard p.count > 1, t < 1 else { return p.last.map { [$0] } ?? [] }
        var left = length(p) * max(0, t)
        for i in 1..<p.count {
            let step = meters(p[i - 1], p[i])
            if left < step { return [mix(p[i - 1], p[i], left / step)] + Array(p[i...]) }
            left -= step
        }
        return [p[p.count - 1]]
    }

    /// Le trajet à partir de `car`, ou nil si elle roule ailleurs.
    static func tail(_ p: [CLLocationCoordinate2D], from car: CLLocationCoordinate2D) -> [CLLocationCoordinate2D]? {
        guard let at = place(p, car), at.away < 40 else { return nil }
        return ahead(p, from: car)
    }

    /// Le tracé découpé en petits morceaux de plus en plus doux, sur un fin contour noir.
    static func lines(_ p: [CLLocationCoordinate2D], width: Double, opacity: Double = 1) -> [PolylineAnnotation] {
        guard p.count > 1 else { return [] }
        var total = 0.0
        for i in 1..<p.count { total += meters(p[i - 1], p[i]) }
        guard total > 0 else { return [] }
        func piece(_ c: [CLLocationCoordinate2D], _ color: UIColor, _ w: Double, _ alpha: Double) -> PolylineAnnotation {
            var a = PolylineAnnotation(lineCoordinates: c)
            a.lineColor = StyleColor(color)
            a.lineWidth = w
            a.lineJoin = .round
            a.lineOpacity = alpha * opacity
            return a
        }
        var out = [piece(p, .black, width + 3, 0.5)]
        let parts = 28
        var current = [p[0]], done = 0.0, part = 1
        for i in 1..<p.count {
            var a = p[i - 1]
            let b = p[i]
            var left = meters(a, b)
            while part < parts, left > 0, done + left >= total * Double(part) / Double(parts) {
                let step = max(0, total * Double(part) / Double(parts) - done)
                let cut = mix(a, b, min(1, step / left))
                current.append(cut)
                out.append(piece(current, color((Double(part) - 0.5) / Double(parts)), width, 1))
                current = [cut]; a = cut; done += step; left -= step; part += 1
            }
            current.append(b); done += left
        }
        out.append(piece(current, color((Double(part) - 0.5) / Double(parts)), width, 1))
        return out
    }

    /// Vrai quand le nouveau tracé prend un autre chemin, et pas seulement un tracé raccourci.
    static func changed(_ old: [CLLocationCoordinate2D], _ new: [CLLocationCoordinate2D]) -> Bool {
        guard old.count > 1, new.count > 1 else { return new.count > 1 }
        for i in 1...5 {
            let p = new[(new.count - 1) * i / 5]
            if ahead(old, from: p).count == old.count, meters(old[0], p) > 40 { return true }
        }
        return false
    }
}

/// Bonhomme des cartes : silhouette seule, sans rond ; le contour noir la garde lisible sur toutes les rues.
enum MapMark {
    static let green = UIColor(red: 63 / 255, green: 191 / 255, blue: 135 / 255, alpha: 1)
    static let red = UIColor(red: 255 / 255, green: 92 / 255, blue: 92 / 255, alpha: 1)

    /// Arrêt en route : point noir cerclé de blanc.
    static let stop: UIImage = UIGraphicsImageRenderer(size: CGSize(width: 22, height: 22)).image { _ in
        let o = UIBezierPath(ovalIn: CGRect(x: 4, y: 4, width: 14, height: 14))
        UIColor.black.setFill(); o.fill(); UIColor.white.setStroke(); o.lineWidth = 3; o.stroke()
    }

    /// Bonhomme décalé sur le côté, relié à sa vraie place (le centre de l'image) par un petit trait.
    static func aside(left: Bool) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 150, height: 40)).image { _ in
            let line = UIBezierPath(rect: CGRect(x: left ? 38 : 75, y: 19, width: 37, height: 2))
            UIColor.black.setStroke(); line.lineWidth = 2; line.stroke()
            UIColor.white.setFill(); line.fill()
            person(.white).draw(at: CGPoint(x: left ? 1 : 109, y: 0))
        }
    }

    static func person(_ color: UIColor) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 40, height: 40)).image { _ in
            let head = UIBezierPath(ovalIn: CGRect(x: 13.4, y: 5.4, width: 13.2, height: 13.2))
            // Épaules rondes et larges.
            let body = UIBezierPath()
            body.move(to: CGPoint(x: 7, y: 34.5)); body.addLine(to: CGPoint(x: 7, y: 31))
            body.addCurve(to: CGPoint(x: 16, y: 22), controlPoint1: CGPoint(x: 7, y: 25.5), controlPoint2: CGPoint(x: 11, y: 22))
            body.addLine(to: CGPoint(x: 24, y: 22))
            body.addCurve(to: CGPoint(x: 33, y: 31), controlPoint1: CGPoint(x: 29, y: 22), controlPoint2: CGPoint(x: 33, y: 25.5))
            body.addLine(to: CGPoint(x: 33, y: 34.5))
            body.close()
            UIColor.black.setStroke()
            for shape in [head, body] { shape.lineWidth = 2.8; shape.lineJoinStyle = .round; shape.stroke() }
            color.setFill()
            for shape in [body, head] { shape.fill() }
        }
    }
}

// MARK: - Fenêtres du site (même habillage)

private let modalBg = Color(sd: 0x141416)
private let modalField = Color(sd: 0x1A1A1D)
private let modalLabel = Color(sd: 0xA4A9B4)

private struct ModalHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

struct WebModal<Content: View>: View {
    let title: String
    let onClose: () -> Void
    let content: Content
    @State private var contentHeight: CGFloat = 0
    init(title: String, onClose: @escaping () -> Void, @ViewBuilder _ content: () -> Content) {
        self.title = title; self.onClose = onClose; self.content = content()
    }
    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.opacity(0.62).ignoresSafeArea().onTapGesture(perform: onClose)
            VStack(spacing: 0) {
                HStack {
                    Text(title).font(.system(size: 24, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.65)
                    Spacer()
                    CloseX(onClose)
                }.padding(.horizontal, 20).padding(.vertical, 16)
                Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1)
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) { content }.padding(20)
                        .background(GeometryReader { Color.clear.preference(key: ModalHeightKey.self, value: $0.size.height) })
                }
                // Maximum et non hauteur fixe : clavier ouvert, la fenêtre se réduit et son titre reste visible.
                .frame(maxHeight: min(max(contentHeight, 60), UIScreen.main.bounds.height * 0.62))
                .onPreferenceChange(ModalHeightKey.self) { contentHeight = $0 }
            }
            .background(modalBg)
            .clipShape(RoundedRectangle(cornerRadius: 26))
            .overlay(RoundedRectangle(cornerRadius: 26).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
            .padding(.horizontal, 8).padding(.bottom, 8)
        }
    }
}

private struct ModalPill: ButtonStyle {
    var enabled = true
    var outlined = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 18, weight: .semibold))
            .foregroundColor(outlined ? .white : (enabled ? .black : Color.white.opacity(0.4)))
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(outlined ? Color.clear : (enabled ? Theme.accent : Color(white: 0.06)))
            .overlay(Capsule().stroke(outlined ? Color.white.opacity(0.18) : Color.clear, lineWidth: 1.2))
            .clipShape(Capsule())
            .opacity(configuration.isPressed ? 0.8 : 1)
            .tapSound(configuration.isPressed)
    }
}

/// « Vos idées » et « Signaler un problème » (POST /drivers/me/feedback).
struct FeedbackModal: View {
    let kind: String // "idea" | "report"
    let onClose: () -> Void
    var body: some View {
        WriteTeam(note: TeamNote(subject: kind, title: kind == "idea" ? "Vos idées" : "Signaler un problème",
                                 hint: kind == "idea" ? "Dites-nous ce qui rendrait StrasDrive meilleur." : "Expliquez ce qui ne va pas, en quelques mots.", feedback: kind), close: onClose)
    }
}

/// Questions fréquentes du chauffeur : bouton « ? » de l'accueil et page Assistance.
let driverFaq: [(String, String)] = [
    ("Comment fonctionne l'attribution des courses ?", "Chaque course est proposée aux chauffeurs disponibles selon plusieurs critères, comme la distance jusqu'au client, la gamme du véhicule, leurs préférences et le partage des courses. Elle reste ouverte 15 secondes et le premier qui accepte la prend. Vous pouvez accepter depuis la notification, ou refuser sans aucune pénalité. Pour que chacun ait sa part, un chauffeur qui gagne nettement plus par heure en ligne que les autres peut laisser passer son tour. Votre position doit être à jour pour recevoir des courses. Si une attribution vous semble injuste, demandez à l'assistance : une personne la réexamine."),
    ("Puis-je refuser les paiements en espèces ?", "Oui, utilisez le bouton Billet en haut à droite pour désactiver ou réactiver les courses en espèces à tout moment."),
    ("Où trouver ma feuille de route ?", "Dès qu'une course est acceptée et jusqu'à sa fin, touchez le bouton blanc avec un document, à gauche de la carte."),
    ("Quand sont versés mes gains ?", "Les virements automatiques sont émis chaque lundi à minuit directement sur votre compte bancaire."),
]

/// « Assistance & FAQ » : fenêtre centrée ; le titre et le bouton X restent toujours visibles, seules les questions défilent.
struct FaqModal: View {
    let onClose: () -> Void
    let onSupport: () -> Void

    var body: some View {
        WebModal(title: "Questions fréquentes", onClose: onClose) {
            ForEach(Array(driverFaq.enumerated()), id: \.offset) { _, item in
                VStack(alignment: .leading, spacing: 5) {
                    Text(item.0).font(.system(size: 15, weight: .bold)).foregroundColor(.white).fixedSize(horizontal: false, vertical: true)
                    Text(item.1).font(.system(size: 14)).foregroundColor(modalLabel).lineSpacing(2.5).fixedSize(horizontal: false, vertical: true)
                }
                .padding(.horizontal, 14).padding(.vertical, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(modalField).clipShape(RoundedRectangle(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.white.opacity(0.08), lineWidth: 1))
            }
            Button("Contacter l’assistance", action: onSupport).buttonStyle(ModalPill())
        }
    }
}

/// « Mode Destination » : raccourcis, recherche d'adresse, Activer / Désactiver.
struct DestinationModal: View {
    let onClose: () -> Void
    let onChanged: () -> Void
    @EnvironmentObject var session: Session
    @State private var status: JSON?
    @State private var error = ""
    @State private var busy = false
    @State private var target: Place?
    /// Raccourci dont on écrit l'adresse : « home » ou « favorite ».
    @State private var editing: String?
    /// Un raccourci touché vide le champ d'adresse.
    @State private var chosen = 0

    private struct Shortcut { let id: String; let label: String; let icon: String; let place: Place? }
    private func place(_ name: String, _ lat: Double, _ lng: Double) -> Place {
        Place(["name": name, "address": name, "lat": lat, "lng": lng])
    }
    private var shortcuts: [Shortcut] {
        [
            Shortcut(id: "home", label: "Maison", icon: "house", place: saved("home")),
            Shortcut(id: "favorite", label: "Favori", icon: "star", place: saved("favorite")),
            Shortcut(id: "center", label: "Centre-ville", icon: "building.2", place: place("Place Kléber, 67000 Strasbourg", 48.5833, 7.7458)),
            Shortcut(id: "station", label: "Gare", icon: "tram", place: place("Gare de Strasbourg", 48.5851, 7.7346)),
            Shortcut(id: "airport", label: "Aéroport", icon: "airplane", place: place("Aéroport de Strasbourg · SXB", 48.5385, 7.6282)),
        ]
    }
    private var isActive: Bool { (status?.b("active") ?? false) && !(status?.o("target").s("address") ?? "").isEmpty }
    private var remaining: Int { status?.i("remaining") ?? 0 }
    private var storeKey: String { "strasdrive.destination.\(session.user.s("id"))." }

    private func saved(_ id: String) -> Place? {
        guard let d = UserDefaults.standard.dictionary(forKey: storeKey + id) else { return nil }
        return Place(["name": d["address"] as? String ?? "", "address": d["address"] as? String ?? "", "lat": d["lat"] as? Double ?? 0, "lng": d["lng"] as? Double ?? 0])
    }

    var body: some View {
        WebModal(title: isActive ? "Mode Destination" : "Où allez-vous ?", onClose: onClose) {
            if status == nil {
                Text(error.isEmpty ? "Chargement…" : error).foregroundColor(error.isEmpty ? modalLabel : Theme.danger)
                if !error.isEmpty { RPButton(title: "Réessayer", white: false) { error = ""; load() } }
            } else if isActive {
                RPText(title: "Vers \(Self.label(status?.o("target").s("address") ?? "", user: session.user.s("id")).0)", detail: status?.o("target").s("address") ?? "")
                RPButton(title: "Arrêter", white: false, busy: busy) { change("deactivate") }
            } else {
                Text(remaining > 0 ? "\(remaining) fois restante\(remaining > 1 ? "s" : "") aujourd’hui" : "Déjà utilisé deux fois aujourd’hui").font(.system(size: 14)).foregroundColor(modalLabel)
                if let id = editing {
                    AddressField(hint: id == "home" ? "Adresse de la maison" : "Adresse favorite", auto: true) { if let p = $0 { keep(id, p) } }.id(id)
                } else {
                    AddressField(hint: "Une autre adresse", place: custom.flatMap { _ in target }) { p in
                        target = p.map { (found: Place) -> Place in let address = found.address.isEmpty ? found.name : found.address; return Place(name: address, address: address, lat: found.lat, lng: found.lng) }
                    }.id("autre\(chosen)")
                }
                VStack(spacing: 0) {
                    ForEach(Array(shortcuts.enumerated()), id: \.offset) { index, s in
                        let on = s.place != nil && target?.address == s.place?.address
                        if index > 0 { RPLine() }
                        HStack(spacing: 10) {
                            Button { use(s) } label: {
                                HStack(spacing: 14) {
                                    Image(systemName: s.icon).font(.system(size: 17)).foregroundColor(on ? .black : .white).frame(width: 44, height: 44).background(Circle().fill(on ? Color.white : Color(sd: 0x242428)))
                                    RPText(title: s.label, detail: s.place?.address ?? "Ajouter une adresse")
                                }.contentShape(Rectangle())
                            }.buttonStyle(TapStyle())
                            if s.id == "home" || s.id == "favorite" {
                                Button { editing = s.id } label: { Image(systemName: "pencil").font(.system(size: 16)).foregroundColor(modalLabel).frame(width: 40, height: 44) }.buttonStyle(TapStyle()).accessibilityLabel("Modifier \(s.label)")
                            }
                            if on { Image(systemName: "checkmark.circle").font(.system(size: 20)).foregroundColor(.white) }
                        }.frame(minHeight: 64)
                    }
                }
                RPButton(title: target.map { "Activer vers \(Self.label($0.address, user: session.user.s("id")).0)" } ?? "Activer", busy: busy) { change("activate") }
                    .disabled(target == nil || remaining <= 0).opacity(target == nil || remaining <= 0 ? 0.5 : 1)
            }
            if status != nil { ErrorText(message: error) }
        }
        .onAppear(perform: load)
    }

    private func use(_ s: Shortcut) {
        error = ""
        guard let p = s.place else { editing = s.id; return }
        editing = nil; chosen += 1; target = p
    }
    /// Adresse de Maison ou Favori : enregistrée sur ce téléphone et choisie tout de suite.
    private func keep(_ id: String, _ p: Place) {
        let address = p.address.isEmpty ? p.name : p.address
        UserDefaults.standard.set(["address": address, "lat": p.lat, "lng": p.lng], forKey: storeKey + id)
        target = Place(name: address, address: address, lat: p.lat, lng: p.lng)
        editing = nil
    }
    /// Adresse cherchée à la main, affichée dans le champ.
    private var custom: String? {
        guard let t = target, !shortcuts.contains(where: { $0.place?.address == t.address }) else { return nil }
        return t.address
    }
    /// Nom court (Maison, Gare…), icône, et si ce nom remplace l'adresse.
    static func label(_ address: String, user: String) -> (String, String, Bool) {
        let fixed = [("Centre-ville", "building.2", "Place Kléber, 67000 Strasbourg"), ("Gare", "tram", "Gare de Strasbourg"), ("Aéroport", "airplane", "Aéroport de Strasbourg · SXB")]
        for (id, name, icon) in [("home", "Maison", "house"), ("favorite", "Favori", "star")] {
            if let d = UserDefaults.standard.dictionary(forKey: "strasdrive.destination.\(user).\(id)"), d["address"] as? String == address { return (name, icon, true) }
        }
        if let f = fixed.first(where: { $0.2 == address }) { return (f.0, f.1, true) }
        return (String(address.split(separator: ",").first ?? ""), "pin", false)
    }

    private func load() {
        Task {
            do { status = try await NativeAPI.shared.call("GET", "/drivers/me/destination"); onChanged() }
            catch { self.error = error.localizedDescription }
        }
    }

    private func change(_ action: String) {
        busy = true; error = ""
        var body: JSON = ["action": action]
        if action == "activate", let t = target { body["target"] = ["address": t.address, "lat": t.lat, "lng": t.lng] }
        Task {
            do {
                status = try await NativeAPI.shared.call("POST", "/drivers/me/destination", body: body)
                target = nil
                onChanged()
                if action == "activate" { onClose() }
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

// MARK: - Accueil chauffeur (hors course)

struct DriverIdleView: View {
    @Environment(\.tabVisible) private var visible
    @EnvironmentObject var model: DriverModel
    @EnvironmentObject var session: Session
    @State private var destinationLine: [CLLocationCoordinate2D] = []
    @State private var stopping = false
    @State private var modal: String?
    @State private var goldActive = false
    @State private var supportOpen = false
    @State private var statusOpen = false
    /// Le volet « en ligne » suit le doigt ; il revient tout seul si le geste est interrompu.
    @GestureState(resetTransaction: Transaction(animation: DriverIdleView.sheetMotion)) private var sheetDrag: CGFloat = 0
    private static let sheetMotion = Animation.timingCurve(0.22, 0.61, 0.36, 1, duration: 0.4)

    private var petActive: Bool {
        let classes = (model.driver["acceptsClasses"] as? [String]) ?? []
        return model.driver.s("vehicleClass") == "pet" || classes.contains("pet")
    }
    private var cashActive: Bool { (model.driver.o("tripPrefs")["acceptCash"] as? Bool) ?? true }

    /// Règle serveur : à −20 € de solde ou moins, plus de courses en espèces ; sous −25 €, plus de passage en ligne.
    /// Sans ce bandeau, le chauffeur ne comprend pas pourquoi aucune course n'arrive.
    @ViewBuilder private var debtBanner: some View {
        // Chauffeur exempté par l'admin (drivers.cash_debt_exempt) : la règle ne s'applique pas, pas de bandeau.
        if !model.driver.b("cashDebtExempt"), let balance = model.walletBalance, balance <= -20 {
            let blocked = balance < -25
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 18)).foregroundColor(Theme.warning)
                VStack(alignment: .leading, spacing: 3) {
                    Text(blocked ? "Solde à régulariser" : "Courses en espèces suspendues")
                        .font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                    Text(blocked
                         ? "Votre solde est de \(euro(balance)). En dessous de −25 €, vous ne pouvez plus passer en ligne. Rechargez votre solde pour recevoir des courses."
                         : "Votre solde est de \(euro(balance)). À partir de −20 €, vous ne recevez plus de courses payées en espèces. Rechargez votre solde pour les recevoir à nouveau.")
                        .font(.system(size: 13)).foregroundColor(Color.white.opacity(0.8)).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }
            .padding(12)
            .background(Color(sd: 0x242428).opacity(0.95))
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.warning.opacity(0.6), lineWidth: 1))
            .padding(.horizontal, 12).padding(.top, 8)
        }
    }
    /// Message centré sous la carte du haut : il s'efface seul après 4 s, ou d'un appui.
    @ViewBuilder private var notice: some View {
        if let reason = model.gone {
            Button { model.gone = nil } label: { GoneNotice(reason: reason) }.buttonStyle(TapStyle())
                .padding(.horizontal, 14).padding(.top, 10).transition(.opacity)
                .task(id: reason) {
                    try? await Task.sleep(nanoseconds: 6_000_000_000)
                    if !Task.isCancelled, model.gone == reason { model.gone = nil }
                }
        }
        if !model.error.isEmpty {
            Button { model.error = "" } label: {
                Text(model.error).font(.system(size: 14, weight: .semibold)).foregroundColor(.white)
                    .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 18).padding(.vertical, 12)
                    .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 16))
                    .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.danger.opacity(0.5), lineWidth: 1))
                    .shadow(color: Color.black.opacity(0.45), radius: 10, y: 4)
            }
            .buttonStyle(TapStyle())
            .padding(.horizontal, 24).padding(.top, 12)
            .transition(.opacity)
            .task(id: model.error) {
                let shown = model.error
                try? await Task.sleep(nanoseconds: 4_000_000_000)
                if !Task.isCancelled, model.error == shown { model.error = "" }
            }
        }
    }
    private var destinationActive: Bool { model.driver.o("destination").b("active") }
    /// Taille commune des petits boutons ronds (haut et bas de l'accueil).
    static let small: CGFloat = 36

    var body: some View {
        ZStack {
            MapPane(pins: [], follow: true, online: model.online, isClient: false, route: destinationActive ? destinationLine : []).ignoresSafeArea()
            VStack(spacing: 0) { topCard; debtBanner; notice; Spacer() }.animation(.easeInOut(duration: 0.25), value: model.error)
            VStack(spacing: 0) {
                Spacer()
                if destinationActive { destinationBar }
                HStack(alignment: .bottom) {
                    VStack(spacing: 14) {
                        round("lightbulb.fill", tint: Color(sd: 0xFFFFFF), ring: Color(sd: 0x78787C)) { modal = "idea" }
                        round("exclamationmark.triangle", tint: Color(sd: 0xFFFFFF), ring: Color(sd: 0x78787C)) { modal = "report" }
                        // SOS : rond 44 px, fond gris, bord rouge 40 %.
                        Button { modal = "sos" } label: {
                            Text("SOS").font(.system(size: 12, weight: .heavy)).foregroundColor(Color(sd: 0xFF5C5C))
                                .frame(width: 44, height: 44).background(Color(sd: 0x141416)).clipShape(Circle())
                                .overlay(Circle().stroke(Color(sd: 0xFF5C5C, alpha: 0.4), lineWidth: 1))
                        }
                    }
                    Spacer()
                    if !model.online { goButton }
                    Spacer()
                    round("questionmark.circle", tint: .white, ring: Color(sd: 0x78787C)) { modal = "faq" }
                }
                .padding(.horizontal, 14).padding(.bottom, model.online ? 12 : 14)
                // Au-dessus de GO : la bande le recouvre en montant et le découvre en descendant.
                if model.online { onlineStrip.transition(.move(edge: .bottom)).zIndex(1) }
            }
            .animation(.easeInOut(duration: 0.3), value: model.online)
            overlayModal
        }
        .navigationBarHidden(true)
        .sheet(isPresented: $supportOpen) { NavigationView { DriverSupportView(onClose: { supportOpen = false }) }.accentColor(Theme.accent) }
        .onAppear { loadGold(); statusOpen = false; DriverModel.homeOnScreen = visible }
        .onChange(of: visible) { DriverModel.homeOnScreen = $0 }
        .task(id: destinationKey) { await loadLine() }
        .onSaved("/drivers/me/gold") { _ in loadGold() }
        .onChange(of: model.online) { on in
            if on { statusOpen = false; return }
            // Le volet descend entier, puis se referme une fois hors de l'écran.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { if !model.online { statusOpen = false } }
        }
    }

    @ViewBuilder private var overlayModal: some View {
        if modal == "idea" || modal == "report" {
            FeedbackModal(kind: modal ?? "idea") { modal = nil }.transition(.opacity)
        } else if modal == "faq" {
            FaqModal(onClose: { modal = nil }, onSupport: { modal = nil; supportOpen = true })
        } else if modal == "destination" {
            DestinationModal(onClose: { modal = nil }, onChanged: { model.reloadProfile() })
        } else if modal == "sos" {
            SOSView(onClose: { modal = nil }).transition(.opacity)
        }
    }

    private var destinationAddress: String { model.driver.o("destination").o("target").s("address") }
    private var destinationKey: String { destinationActive ? "\(model.driver.o("destination").o("target").d("lat")),\(model.driver.o("destination").o("target").d("lng"))" : "" }

    private var destinationBar: some View {
        let label = DestinationModal.label(destinationAddress, user: session.user.s("id"))
        return HStack(spacing: 13) {
            Image(systemName: label.1).font(.system(size: 17)).foregroundColor(.black).frame(width: 44, height: 44).background(Circle().fill(Color.white))
            RPText(title: "Vers \(label.0)", detail: label.2 ? destinationAddress : "")
            RPSmall(title: "Arrêter") {
                stopping = true
                Task {
                    do { _ = try await NativeAPI.shared.call("POST", "/drivers/me/destination", body: ["action": "deactivate"]) } catch { model.error = error.localizedDescription }
                    model.reloadProfile(); stopping = false
                }
            }.disabled(stopping)
        }
        .padding(.horizontal, 12).padding(.vertical, 10).background(RoundedRectangle(cornerRadius: 20).fill(Color(sd: 0x141416))).overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        .padding(.horizontal, 14).padding(.bottom, 12)
    }

    /// Itinéraire vers la destination active, demandé une seule fois par destination.
    private func loadLine() async {
        destinationLine = []
        guard destinationActive else { return }
        var here = NativeLocation.shared.last?.coordinate
        for _ in 0..<20 where here == nil && !Task.isCancelled { try? await Task.sleep(nanoseconds: 1_000_000_000); here = NativeLocation.shared.last?.coordinate }
        guard let from = here, !Task.isCancelled, let res = try? await NativeAPI.shared.call("GET", "/drivers/me/destination?from=\(from.latitude),\(from.longitude)"), !Task.isCancelled else { return }
        destinationLine = ((res["routeGeometry"] as? [Any]) ?? []).compactMap { item in
            guard let pair = item as? [Any], pair.count >= 2, let lng = (pair[0] as? NSNumber)?.doubleValue, let lat = (pair[1] as? NSNumber)?.doubleValue else { return nil }
            return CLLocationCoordinate2D(latitude: lat, longitude: lng)
        }
    }

    private func loadGold() {
        Task {
            if let res = try? await NativeAPI.shared.call("GET", "/drivers/me/gold") { goldActive = res.o("gold").b("active") }
        }
    }

    private func round(_ icon: String, tint: Color, ring: Color, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            // Boutons latéraux : 44 px, fond gris, contour gris.
            Image(systemName: icon).font(.system(size: 17)).foregroundColor(tint)
                .frame(width: 44, height: 44).background(Color(sd: 0x141416)).clipShape(Circle())
                .overlay(Circle().stroke(ring, lineWidth: 1))
                .shadow(color: Color.black.opacity(0.45), radius: 8, y: 4)
        }
    }

    private var bulbButton: some View {
        Button { modal = "idea" } label: {
            Image(systemName: "lightbulb.fill").font(.system(size: 16)).foregroundColor(.white)
                .frame(width: Self.small, height: Self.small).background(Color(sd: 0x141416).opacity(0.92)).clipShape(Circle())
                .overlay(Circle().stroke(Color.white.opacity(0.9), lineWidth: 1.6))
                .shadow(color: Color.white.opacity(0.65), radius: 7)
                .frame(width: 44, height: 44).contentShape(Circle())
        }
    }

    private func islandButton(_ icon: String, active: Bool, busy: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            // 34 px, fond gris ; allumé = contour blanc, éteint = contour gris.
            Image(systemName: icon).font(.system(size: 15, weight: .regular))
                .foregroundColor(active ? .white : Color(sd: 0xA4A9B4))
                .frame(width: 34, height: 34)
                .background(Color(sd: 0x242428))
                .clipShape(Circle())
                .overlay(Circle().stroke(active ? Color.white : Color(sd: 0x2F2F33), lineWidth: 1.5))
                .animation(.easeInOut(duration: 0.25), value: active)
                .opacity(busy ? 0.6 : 1)
        }.disabled(busy)
    }

    private var topCard: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                StrasDriveLogo().frame(width: 24, height: 24)
                    // Fond noir : un bord blanc fin garde le logo visible.
                    .overlay(RoundedRectangle(cornerRadius: 7, style: .continuous).stroke(Color(sd: 0xEBEBEE), lineWidth: 1))
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 6) {
                        Text("StrasDrive").font(.system(size: 14, weight: .bold)).foregroundColor(.white)
                        if goldActive {
                            Text("Gold").font(.system(size: 9.3, weight: .semibold)).foregroundColor(.white)
                                .padding(.horizontal, 5).padding(.vertical, 1)
                                .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color.white.opacity(0.45), lineWidth: 1))
                        }
                    }
                    HStack(spacing: 5) {
                        Circle().fill(model.online ? Theme.ok : Color(sd: 0x6F737C)).frame(width: 6, height: 6)
                            .shadow(color: model.online ? Theme.ok.opacity(0.95) : .clear, radius: 3)
                            .shadow(color: model.online ? Theme.ok.opacity(0.6) : .clear, radius: 7)
                        Text(model.online ? "EN LIGNE" : "HORS LIGNE").font(.system(size: 10, weight: .semibold)).tracking(0.8)
                            .foregroundColor(model.online ? Theme.ok : Color(sd: 0xA4A9B4))
                    }
                }
                Spacer()
                islandButton("pawprint", active: petActive, busy: model.toggling == "pet") { model.togglePet() }
                islandButton("banknote", active: cashActive, busy: model.toggling == "cash") { model.toggleCash() }
                islandButton("pin", active: destinationActive, busy: false) { modal = "destination" }
            }
            Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1)
            VStack(spacing: 3) {
                Text("Aujourd'hui").font(.system(size: 12, weight: .medium)).foregroundColor(Color(sd: 0xA4A9B4))
                Text(euro(model.todayEarnings)).font(.system(size: 15, weight: .bold)).monospacedDigit().foregroundColor(.white)
                if model.lastRideEarnings > 0 { Text("Dernière course · \(euro(model.lastRideEarnings))").font(.system(size: 12.5, weight: .semibold)).monospacedDigit().foregroundColor(Color(sd: 0xD5D7DD)) }
                if let tip = model.tip {
                    HStack(spacing: 8) {
                        Image(systemName: "eurosign.circle.fill").font(.system(size: 18, weight: .semibold))
                        Text("+ \(euro(tip.d("tip")))").font(.system(size: 17, weight: .heavy)).monospacedDigit()
                        Button { model.thankForTip() } label: {
                            HStack(spacing: 6) { Image(systemName: model.tipThanked ? "heart.fill" : "heart").font(.system(size: 13, weight: .bold)); Text(model.tipThanked ? "Merci envoyé" : "Remercier").font(.system(size: 13.5, weight: .bold)) }
                                .foregroundColor(.black).padding(.horizontal, 13).frame(height: 34).background(Capsule().fill(Color.white))
                        }.buttonStyle(TapStyle()).padding(.leading, 6)
                    }.foregroundColor(Theme.ok).padding(.top, 6).transition(.opacity)
                }
            }.frame(maxWidth: .infinity)
        }
        // Même section que le site : rayon 24, fond gris, bord gris fin, ombre.
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(Color(sd: 0x141416))
        .clipShape(RoundedRectangle(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(Color(sd: 0x3E3E42), lineWidth: 1))
        .shadow(color: Color.black.opacity(0.5), radius: 18, y: 8)
        .padding(.horizontal, 12).padding(.top, 12)
    }

    private func ringFrame(_ t: Double, offset: Double) -> (CGFloat, Double) {
        let p = (t + offset).truncatingRemainder(dividingBy: 8) / 8
        let scale = 1.0 + 0.45 * p
        let opacity = p < 0.2 ? 0.6 * (p / 0.2) : 0.6 * (1 - (p - 0.2) / 0.8)
        return (CGFloat(scale), opacity)
    }

    private var goButton: some View {
        Button { model.setOnline(true) } label: {
            ZStack {
                if !model.busy {
                    TimelineView(.animation(minimumInterval: nil, paused: !visible)) { tl in
                        let t = tl.date.timeIntervalSinceReferenceDate
                        ZStack {
                            ForEach(0..<2, id: \.self) { i in
                                let f = ringFrame(t, offset: i == 0 ? 0 : 4)
                                Capsule().stroke(Color(sd: 0xFFFFFF), lineWidth: 2).frame(width: 93, height: 55)
                                    .scaleEffect(f.0).opacity(f.1)
                            }
                        }
                    }
                }
                // Comme le site : 93 × 55, fond noir, contour blanc fin.
                Capsule().fill(Color.black).frame(width: 93, height: 55)
                Capsule().stroke(Color(sd: 0xFFFFFF, alpha: 0.4), lineWidth: 1).frame(width: 93, height: 55)
                if model.busy { ProgressView().tint(.white) } else { Text("GO").font(.system(size: 16, weight: .heavy)).tracking(1).foregroundColor(.white) }
            }
            .frame(width: 130, height: 90).offset(y: -8)
        }.buttonStyle(PlainButtonStyle()).disabled(model.busy)
    }

    private var stripColor: Color { .black }

    private var onlineStrip: some View {
        let panelH = max(210, UIScreen.main.bounds.height * 0.5 - 150)
        // Partie visible du contenu : il est toujours là, caché sous la barre, et la bande le découvre en montant.
        let shown = min(panelH, max(0, (statusOpen ? panelH : 0) - sheetDrag))
        return VStack(spacing: 0) {
            Button { toggleStatus() } label: {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Vous êtes en ligne").font(.system(size: 14, weight: .medium)).foregroundColor(.white)
                        Text("En attente d’une course").font(.system(size: 11)).foregroundColor(Color(white: 0.6))
                    }
                    Spacer()
                    VStack(spacing: 2) {
                        Image(systemName: "chevron.up").font(.system(size: 14, weight: .semibold)).foregroundColor(Color(white: 0.8))
                            .rotationEffect(.degrees(180 * Double(shown / panelH)))
                        SonarRadar().frame(width: 30, height: 30)
                    }
                }
                .padding(.horizontal, 18).frame(minHeight: 64).frame(maxWidth: .infinity)
                .background(WaveSweep())
                .contentShape(Rectangle())
            }.buttonStyle(TapStyle())
            VStack(spacing: 10) {
                Circle().fill(Theme.ok).frame(width: 7, height: 7).padding(.top, 14)
                Text("Prêt pour votre prochaine course").font(.system(size: 15, weight: .medium)).foregroundColor(.white)
                Text("Vous recevrez les nouvelles demandes ici. Vos clients privés peuvent voir votre position approximative tant que vous êtes en ligne.")
                    .font(.system(size: 12)).foregroundColor(Color(sd: 0xA4A9B4))
                    .multilineTextAlignment(.center).frame(maxWidth: 320)
                Spacer(minLength: 4)
                Button { model.setOnline(false) } label: { PowerOrbit(moving: shown > 0) }.buttonStyle(PlainButtonStyle()).disabled(model.busy)
                Spacer(minLength: 8)
            }
            .padding(.horizontal, 20)
            .frame(maxWidth: .infinity).frame(height: panelH)
            .modifier(SheetReveal(shown: shown))
            .allowsHitTesting(statusOpen)
            .accessibilityHidden(!statusOpen)
        }
        .background(stripColor)
        .gesture(DragGesture(minimumDistance: 10, coordinateSpace: .global)
            .updating($sheetDrag) { value, drag, _ in drag = value.translation.height }
            .onEnded { value in
                let rest = (statusOpen ? panelH : 0) - value.predictedEndTranslation.height
                withAnimation(Self.sheetMotion) { statusOpen = rest > panelH / 2 }
            })
    }

    private func toggleStatus() {
        withAnimation(Self.sheetMotion) { statusOpen.toggle() }
    }
}

/// Hauteur visible du volet, recalculée à chaque image : la bande, les textes et le bouton bougent d'un seul bloc.
private struct SheetReveal: ViewModifier, Animatable {
    var shown: CGFloat
    var animatableData: CGFloat {
        get { shown }
        set { shown = newValue }
    }
    func body(content: Content) -> some View {
        content.frame(height: max(0, shown), alignment: .top).clipped()
    }
}

// MARK: - Animations de l'état « en ligne » (identiques au site)

/// Radar : 3 cercles, croix, balayage tournant (1 tour / 4 s), vert « en ligne ».
struct SonarRadar: View {
    @Environment(\.tabVisible) private var visible
    private let c = Theme.ok
    var body: some View {
        TimelineView(.animation(minimumInterval: nil, paused: !visible)) { tl in
            let angle = (tl.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 4) / 4) * 360
            ZStack {
                Circle().stroke(c.opacity(0.9), lineWidth: 1)
                Circle().stroke(c.opacity(0.55), lineWidth: 1).scaleEffect(CGFloat(0.66))
                Circle().stroke(c.opacity(0.4), lineWidth: 1).scaleEffect(CGFloat(0.33))
                Rectangle().fill(c.opacity(0.35)).frame(width: 1)
                Rectangle().fill(c.opacity(0.35)).frame(height: 1)
                Circle().fill(AngularGradient(gradient: Gradient(stops: [
                    .init(color: c.opacity(0), location: 0.0), .init(color: c.opacity(0), location: 0.7),
                    .init(color: c.opacity(0.7), location: 1.0)]), center: .center))
                    .rotationEffect(.degrees(angle))
            }
        }
    }
}

/// Vague lumineuse qui traverse la bande pendant les derniers 32 % de chaque cycle de 4 s.
struct WaveSweep: View {
    @Environment(\.tabVisible) private var visible
    var body: some View {
        GeometryReader { geo in
            TimelineView(.animation(minimumInterval: nil, paused: !visible)) { tl in
                let phase = tl.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 4) / 4
                let active = phase > 0.68
                let p = active ? (phase - 0.68) / 0.32 : 0
                let x = (0.45 - 1.45 * p) * geo.size.width
                LinearGradient(colors: [.clear, Theme.ok.opacity(0.16), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: geo.size.width * 0.6)
                    .offset(x: x)
                    .opacity(active ? 1 - p * 0.6 : 0)
            }
        }.clipped()
    }
}

/// Bouton rouge d'arrêt avec anneau orbital (arcs haut/bas, -60° ↔ 120°, 8 s).
struct PowerOrbit: View {
    var moving = true
    @Environment(\.tabVisible) private var visible
    private let red = Color(sd: 0xFF5C5C)
    var body: some View {
        ZStack {
            Circle().fill(LinearGradient(colors: [Color(sd: 0x2A0B0E), Color(sd: 0x141416)], startPoint: .top, endPoint: .bottom))
                .frame(width: 72, height: 72)
            Circle().stroke(red.opacity(0.45), lineWidth: 1.5).frame(width: 72, height: 72)
            Image(systemName: "power").font(.system(size: 30, weight: .medium)).foregroundColor(red)
            TimelineView(.animation(minimumInterval: nil, paused: !moving || !visible)) { tl in
                let t = tl.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 8) / 8
                let eased = 0.5 - 0.5 * cos(t * 2 * .pi)
                ZStack {
                    Circle().trim(from: 0.625, to: 0.875).stroke(red, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                    Circle().trim(from: 0.125, to: 0.375).stroke(red, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                }
                .frame(width: 88, height: 88)
                .rotationEffect(.degrees(-60 + 180 * eased))
            }
        }
        .frame(width: 96, height: 96)
    }
}

// MARK: - Logo StrasDrive (copie de src/components/brand/KovaLogo.jsx)

/// Le S dessiné comme une route, ligne centrale en pointillés et flèche dorée.
struct StrasDriveLogo: View {
    private static func arc(_ path: inout Path, cx: CGFloat, cy: CGFloat, from a: Double, to b: Double) {
        let steps = 48
        for i in 0...steps {
            let d = (a + (b - a) * Double(i) / Double(steps)) * .pi / 180
            let p = CGPoint(x: cx + 6 * CGFloat(cos(d)), y: cy + 6 * CGFloat(sin(d)))
            if path.isEmpty { path.move(to: p) } else { path.addLine(to: p) }
        }
    }
    /// Route : arc haut (centre 24,18) de -30° à -270°, arc bas (centre 24,30) de -90° à 150°.
    private static var road: Path {
        var p = Path(); arc(&p, cx: 24, cy: 18, from: -30, to: -270); arc(&p, cx: 24, cy: 30, from: -90, to: 150); return p
    }
    /// Ligne centrale : s'arrête juste devant la flèche.
    private static var centre: Path {
        var p = Path(); arc(&p, cx: 24, cy: 18, from: -30, to: -270); arc(&p, cx: 24, cy: 30, from: -90, to: 75); return p
    }

    var body: some View {
        Canvas { ctx, size in
            let k = min(size.width, size.height) / 48
            ctx.scaleBy(x: k, y: k)
            let tile = Path(roundedRect: CGRect(x: 0, y: 0, width: 48, height: 48), cornerRadius: 14, style: .continuous)
            ctx.fill(tile, with: .color(.black))
            ctx.stroke(Path(roundedRect: CGRect(x: 0.5, y: 0.5, width: 47, height: 47), cornerRadius: 13.5, style: .continuous),
                       with: .color(Color(hex: 0xFAFAF9).opacity(0.08)), lineWidth: 1)
            ctx.stroke(Self.road, with: .linearGradient(Gradient(colors: [Color(hex: 0xFAFAF9), Color(hex: 0xE7E5E4)]),
                                                        startPoint: CGPoint(x: 14, y: 8), endPoint: CGPoint(x: 34, y: 40)),
                       style: StrokeStyle(lineWidth: 8, lineCap: .round, lineJoin: .round))
            ctx.stroke(Self.centre, with: .color(Color(hex: 0x44403C)),
                       style: StrokeStyle(lineWidth: 1.2, lineCap: .round, dash: [2.2, 2.4]))
            let c = CGPoint(x: 22.96, y: 35.91)
            var a = ctx
            a.translateBy(x: c.x, y: c.y); a.rotate(by: .degrees(100))
            var arrow = Path()
            arrow.move(to: CGPoint(x: 0, y: -3.5)); arrow.addLine(to: CGPoint(x: 2.9, y: 3))
            arrow.addLine(to: CGPoint(x: 0, y: 1.5)); arrow.addLine(to: CGPoint(x: -2.9, y: 3)); arrow.closeSubpath()
            a.fill(arrow, with: .linearGradient(Gradient(colors: [Color(hex: 0xEAB308), Color(hex: 0xA16207)]),
                                                startPoint: CGPoint(x: 0, y: -3.5), endPoint: CGPoint(x: 0, y: 3)))
            a.stroke(arrow, with: .color(Color(hex: 0x0C0A09)), style: StrokeStyle(lineWidth: 0.7, lineJoin: .round))
            var shine = Path()
            shine.move(to: CGPoint(x: 0, y: -2.3)); shine.addLine(to: CGPoint(x: 1.2, y: 0.6)); shine.addLine(to: CGPoint(x: 0, y: 0.1)); shine.closeSubpath()
            a.fill(shine, with: .color(Color(hex: 0xFEF9C3).opacity(0.55)))
        }
        .accessibilityHidden(true)
    }
}

private extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}
