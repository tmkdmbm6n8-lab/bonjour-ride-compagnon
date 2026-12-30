import SwiftUI
import UIKit
import MapboxMaps

// Accueil passager identique au site (/dashboard) — miroir de RiderHome.kt (Android) :
// carte plein écran (chauffeurs proches, départ, arrivée, itinéraire doré), volet « Où allez-vous ? »,
// recherche du chauffeur, course en cours, annulation avec motifs, fin de course avec note.

// MARK: - Carte

enum RidePinKind { case pickup, stop, dropoff, car }

struct RidePin {
    let kind: RidePinKind
    let coordinate: CLLocationCoordinate2D
}

struct WebRideMap: UIViewRepresentable {
    var pins: [RidePin]
    var route: [CLLocationCoordinate2D] = []
    var bottomPad: CGFloat = 280
    /// Hauteur cachée en haut par la fiche des adresses.
    var topPad: CGFloat = 40

    func makeUIView(context: Context) -> MapView {
        let center = NativeLocation.shared.last?.coordinate ?? CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521)
        let options = MapInitOptions(cameraOptions: CameraOptions(center: center, zoom: 14.5), styleURI: .dark)
        let map = MapView(frame: .zero, mapInitOptions: options)
        map.ornaments.options.scaleBar.visibility = .hidden
        map.ornaments.options.compass.visibility = .hidden
        map.ornaments.options.logo.margins = CGPoint(x: -9999, y: -9999)
        map.ornaments.options.attributionButton.margins = CGPoint(x: -9999, y: -9999)
        let c = context.coordinator
        c.map = map
        c.lines = map.annotations.makePolylineAnnotationManager()
        c.lines?.lineCap = .round
        c.points = map.annotations.makePointAnnotationManager()
        return map
    }

    func updateUIView(_ map: MapView, context: Context) {
        let c = context.coordinator
        let key = pins.map { "\($0.kind)\($0.coordinate.latitude),\($0.coordinate.longitude)" }.joined(separator: "|") + "|r\(route.count)"
        if key == c.key { return }
        let fixedKey = pins.filter { $0.kind != .car }.map { "\($0.coordinate.latitude),\($0.coordinate.longitude)" }.joined(separator: "|") + "|r\(route.count)"
        let refit = fixedKey != c.fixedKey
        c.key = key; c.fixedKey = fixedKey
        c.pins = pins.filter { $0.kind != .car }
        c.setRoute(route)
        c.move(to: pins.first { $0.kind == .car }?.coordinate)

        guard refit else { return }
        var coords = pins.filter { $0.kind != .car }.map { $0.coordinate } + route
        if coords.isEmpty { return }
        if coords.count == 1, let here = NativeLocation.shared.last?.coordinate, !pins.contains(where: { $0.kind == .dropoff }) { coords.append(here) }
        let lats = coords.map { $0.latitude }, lngs = coords.map { $0.longitude }
        // Tout le trajet, arrêts compris, tient dans la partie visible : entre la fiche du haut et le volet du bas.
        func up(_ lat: Double) -> Double { let angle: Double = Double.pi / 4 + lat * Double.pi / 360; return log(tan(angle)) }
        let low: Double = up(lats.min()!), high: Double = up(lats.max()!)
        let turn: Double = 2 * atan(exp((low + high) / 2)) - Double.pi / 2
        let midLat: Double = turn * 180 / Double.pi
        let center = CLLocationCoordinate2D(latitude: midLat, longitude: (lngs.min()! + lngs.max()!) / 2)
        let size = map.bounds.height > 50 ? map.bounds.size : UIScreen.main.bounds.size
        let wide = max(60, Double(size.width) - 100), tall = max(60, Double(size.height - topPad - bottomPad) - 36)
        let spanX: Double = max((lngs.max()! - lngs.min()!) / 360, 0.00001), spanY = max((high - low) / (2 * .pi), 0.00001)
        let zoomX: Double = log2(wide / (512 * spanX)), zoomY: Double = log2(tall / (512 * spanY))
        let zoom: Double = max(3.0, min(15.5, zoomX, zoomY))
        let target = CameraOptions(center: center, padding: UIEdgeInsets(top: topPad, left: 0, bottom: bottomPad, right: 0), zoom: CGFloat(zoom), bearing: 0, pitch: 0)
        _ = map.camera.ease(to: target, duration: 0.6, curve: .easeInOut, completion: nil)
        // Mouvement coupé en route (clavier qui se ferme, doigt posé) : la carte finit son cadrage.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak map, weak c] in
            guard let map = map, c?.fixedKey == fixedKey, abs(Double(map.mapboxMap.cameraState.zoom) - zoom) > 0.2 else { return }
            _ = map.camera.ease(to: target, duration: 0.4, curve: .easeInOut, completion: nil)
        }
    }

    static func dismantleUIView(_ uiView: MapView, coordinator: Coordinator) { coordinator.timer?.invalidate() }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator {
        weak var map: MapView?
        var points: PointAnnotationManager?
        var lines: PolylineAnnotationManager?
        var key = ""
        var fixedKey = ""
        var pins: [RidePin] = []
        var timer: Timer?
        private var route: [CLLocationCoordinate2D] = []
        private var car: CLLocationCoordinate2D?
        private var opacity = 1.0

        func setRoute(_ next: [CLLocationCoordinate2D]) {
            let smooth = RouteInk.rounded(next)
            // Nouveau chemin : la ligne apparaît en douceur au lieu de sauter.
            if !route.isEmpty, RouteInk.changed(route, smooth) { opacity = 0 }
            before = route
            route = smooth
        }

        private var before: [CLLocationCoordinate2D] = []
        private var goal: CLLocationCoordinate2D?
        private var goalAt = 0.0
        private var path: [CLLocationCoordinate2D] = []
        private var started = 0.0
        private var lasts = 1.8
        private var lineAt = 0.0

        /// La voiture roule sans s'arrêter d'une position à l'autre, le long du trajet : le glissement dure le temps
        /// qui sépare deux positions (environ 5 s), et la ligne raccourcit derrière elle.
        func move(to target: CLLocationCoordinate2D?) {
            let now = CACurrentMediaTime()
            lineAt = 0
            guard let target = target else {
                timer?.invalidate(); timer = nil
                car = nil; goal = nil; path = []; opacity = 1
                draw(now); return
            }
            if goal?.latitude != target.latitude || goal?.longitude != target.longitude {
                let from = car ?? target
                let gap = abs(from.latitude - target.latitude) + abs(from.longitude - target.longitude)
                let every = goal == nil ? 1.8 : now - goalAt
                goal = target; goalAt = now
                path = gap > 0.02 ? [target] : (RouteInk.between(route, from, target) ?? RouteInk.between(before, from, target) ?? [from, target])
                started = now
                // Un peu plus long que l'intervalle : la position suivante arrive avant l'arrêt.
                lasts = every > 8 ? 5.5 : max(1, every * 1.1)
            }
            draw(now)
            guard timer == nil else { return }
            let next = Timer(timeInterval: 1.0 / 30, repeats: true) { [weak self] timer in
                guard let self = self else { timer.invalidate(); return }
                let now = CACurrentMediaTime()
                self.opacity = min(1, self.opacity + 0.1)
                self.draw(now)
                if now - self.started >= self.lasts, self.opacity >= 1 {
                    self.lineAt = 0; self.draw(now)
                    timer.invalidate(); self.timer = nil
                }
            }
            timer = next
            // La voiture avance aussi pendant que le doigt déplace la carte ou le volet.
            RunLoop.main.add(next, forMode: .common)
        }

        private func draw(_ now: Double) {
            let left = path.isEmpty ? [] : RouteInk.walk(path, (now - started) / lasts)
            car = left.first
            // La ligne est plus lourde à dessiner que la voiture : cinq fois par seconde suffisent, son bout est sous la voiture.
            if now - lineAt >= 0.2 || opacity < 1 {
                lineAt = now
                var line = route
                if let goal = goal { line = RouteInk.tail(route, from: goal).map { left.dropLast() + $0 } ?? route }
                lines?.annotations = RouteInk.lines(line, width: 4.5, opacity: opacity)
            }
            mark()
        }

        /// Départ, arrivée et voiture : le passager n'est pas dessiné, le point blanc suffit.
        private func mark() {
            var marks: [PointAnnotation] = pins.enumerated().map { index, pin in
                var a = PointAnnotation(id: "\(pin.kind)\(index)", coordinate: pin.coordinate)
                a.image = pin.kind == .stop ? .init(image: MapMark.stop, name: "sd-stop") : pin.kind == .pickup ? .init(image: WebRideMap.pickupImage, name: "sd-pickup") : .init(image: WebRideMap.dropoffImage, name: "sd-dropoff")
                return a
            }
            if let car = car {
                var a = PointAnnotation(id: "car", coordinate: car)
                a.image = .init(image: WebRideMap.carImage, name: "sd-car")
                marks.append(a)
            }
            points?.annotations = marks
        }
    }

    /// Départ : point blanc cerclé de noir.
    static let pickupImage: UIImage = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 20)).image { _ in
        let o = UIBezierPath(ovalIn: CGRect(x: 3, y: 3, width: 14, height: 14))
        UIColor.white.setFill(); o.fill(); UIColor.black.setStroke(); o.lineWidth = 2.5; o.stroke()
    }

    /// Arrivée : carré rouge arrondi, cerclé de noir.
    static let dropoffImage: UIImage = UIGraphicsImageRenderer(size: CGSize(width: 22, height: 22)).image { _ in
        let r = UIBezierPath(roundedRect: CGRect(x: 3, y: 3, width: 16, height: 16), cornerRadius: 5)
        MapMark.red.setFill(); r.fill(); UIColor.black.setStroke(); r.lineWidth = 2.5; r.stroke()
    }

    /// Chauffeur (.marker-driver) : rond noir 34 px, bord blanc, voiture blanche.
    static let carImage: UIImage = UIGraphicsImageRenderer(size: CGSize(width: 38, height: 38)).image { _ in
        let o = UIBezierPath(ovalIn: CGRect(x: 2, y: 2, width: 34, height: 34))
        UIColor.black.setFill(); o.fill(); UIColor.white.setStroke(); o.lineWidth = 2; o.stroke()
        let config = UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold)
        if let car = UIImage(systemName: "car.fill", withConfiguration: config)?.withTintColor(.white, renderingMode: .alwaysOriginal) {
            car.draw(in: CGRect(x: 19 - car.size.width / 2, y: 19 - car.size.height / 2, width: car.size.width, height: car.size.height))
        }
    }
}

// MARK: - Données de catégories et d'annulation (textes du site)

private let vehicles: [(String, String, String)] = [
    ("economy", "Go", "Des courses au quotidien à prix avantageux"),
    ("comfort", "Comfort", "Voitures récentes, plus d’espace pour les jambes"),
    ("pet", "Pet", "Voyagez sereinement avec votre animal de compagnie"),
    ("xl", "XL", "Jusqu’à 8 passagers"),
]
private let cancelReasons = ["Le chauffeur met trop de temps", "Réservation faite par erreur", "Mes plans ont changé", "J’ai trouvé un autre moyen de transport"]
private let panelBg = Color(sd: 0x000000)
private let inputBg = Color(sd: 0x1A1A1D)
private let accentIcon = Color(sd: 0xFFFFFF)
private let slate = Color(sd: 0xA4A9B4)
private let chipBg = Color(sd: 0x242428)

private func paymentLabel(_ m: String) -> String { m == "cash" ? "espèces" : (m == "card" ? "carte" : "portefeuille") }
private func clockIn(_ seconds: Double) -> String { webFormat(Date().addingTimeInterval(seconds), "HH:mm") }
private func durationShort(_ seconds: Double) -> String {
    let m = Int((seconds / 60).rounded())
    return m < 60 ? "\(max(1, m)) min" : "\(m / 60) h \(String(format: "%02d", m % 60))"
}
private func geometry(_ any: Any?) -> [CLLocationCoordinate2D] {
    guard let arr = any as? [[Any]] else { return [] }
    return arr.compactMap { p in
        guard p.count >= 2, let lng = (p[0] as? NSNumber)?.doubleValue, let lat = (p[1] as? NSNumber)?.doubleValue else { return nil }
        return CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }
}

/// Volet du site (.rider-booking-card) : fond #10131B, rayon 20, bord doré 26 %, marge 20.
private struct PanelHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

private struct RiderPanel<Content: View, Footer: View>: View {
    let inset: CGFloat
    let maxHeight: CGFloat
    let content: Content
    let footer: Footer
    @State private var height: CGFloat = 120
    /// Le bas (paiement, réserver, annuler) reste visible ; au-delà de la hauteur permise, seul le haut défile.
    init(inset: CGFloat = 20, maxHeight: CGFloat = 560, @ViewBuilder _ content: () -> Content, @ViewBuilder footer: () -> Footer) {
        self.inset = inset; self.maxHeight = maxHeight; self.content = content(); self.footer = footer()
    }
    var body: some View {
        VStack(spacing: 0) {
            ScrollView(showsIndicators: false) {
                VStack(alignment: .leading, spacing: 0) { content }
                    .padding(inset)
                    .background(GeometryReader { g in Color.clear.preference(key: PanelHeightKey.self, value: g.size.height) })
            }
            .frame(height: min(height, maxHeight))
            .onPreferenceChange(PanelHeightKey.self) { height = $0 }
            footer
        }
        .background(panelBg)
        .clipShape(RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 22).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
}

private extension RiderPanel where Footer == EmptyView {
    init(@ViewBuilder _ content: () -> Content) { self.init(content, footer: { EmptyView() }) }
}

/// Arrêts et destination : on tient les deux traits pour changer l'ordre, on glisse un arrêt vers la gauche pour le retirer.
private struct OrderRows: View {
    let names: [String]
    let onLast: () -> Void
    let onMove: (Int, Int) -> Void
    let onRemove: (Int) -> Void
    private struct Drag: Equatable { let index: Int; let by: CGFloat }
    /// Remis à zéro par iOS, même si le geste est interrompu.
    @GestureState private var held: Drag? = nil
    @GestureState private var slid: Drag? = nil
    private let step: CGFloat = 34

    private func target(_ from: Int, _ by: CGFloat) -> Int { max(0, min(names.count - 1, from + Int((by / step).rounded()))) }

    private func shift(_ index: Int) -> CGFloat {
        guard let drag = held else { return 0 }
        if drag.index == index {
            let top = -CGFloat(index) * step, bottom = CGFloat(names.count - 1 - index) * step
            return max(top - 6, min(bottom + 6, drag.by))
        }
        let to = target(drag.index, drag.by)
        if drag.index < index && index <= to { return -step }
        if to <= index && index < drag.index { return step }
        return 0
    }

    var body: some View {
        VStack(spacing: 2) {
            ForEach(Array(names.enumerated()), id: \.offset) { index, name in row(index, name) }
        }
    }

    private func row(_ index: Int, _ name: String) -> some View {
        let last = index == names.count - 1
        let lifted = held?.index == index
        let slide: CGFloat = slid?.index == index ? (slid?.by ?? 0) : 0
        return ZStack(alignment: .trailing) {
            if slide < 0 {
                Text("Retirer").font(.system(size: 13.5, weight: .semibold)).foregroundColor(Theme.danger).opacity(slide < -70 ? 1 : 0.5).padding(.trailing, 6)
            }
            HStack(spacing: 0) {
                Button { if last { onLast() } } label: {
                    HStack(spacing: 12) {
                        Group {
                            if last { RoundedRectangle(cornerRadius: 2).fill(MapMarkColor.red) } else { Circle().stroke(Color.white, lineWidth: 2.5) }
                        }.frame(width: 9, height: 9)
                        Text(name).font(.system(size: 14.5)).foregroundColor(.white).lineLimit(1)
                        Spacer(minLength: 0)
                    }.frame(height: 32).contentShape(Rectangle())
                }.buttonStyle(TapStyle()).disabled(!last)
                Image(systemName: "equal").font(.system(size: 16, weight: .medium)).foregroundColor(slate)
                    .frame(width: 44, height: 32).contentShape(Rectangle())
                    .gesture(
                        DragGesture(minimumDistance: 0, coordinateSpace: .global)
                            .updating($held) { value, state, _ in state = Drag(index: index, by: value.translation.height) }
                            .onEnded { value in
                                let to = target(index, value.translation.height)
                                if to != index { onMove(index, to) }
                            }
                    )
                    .accessibilityLabel("Déplacer \(name)")
                    .accessibilityAdjustableAction { way in
                        if way == .increment, index > 0 { onMove(index, index - 1) }
                        if way == .decrement, !last { onMove(index, index + 1) }
                    }
            }
            .background(RoundedRectangle(cornerRadius: 10).fill(lifted ? Color(sd: 0x2A2A2E) : panelBg).padding(.leading, -8))
            .offset(x: slide)
        }
        .frame(height: 32)
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 12, coordinateSpace: .global)
                .updating($slid) { value, state, _ in state = Drag(index: index, by: min(0, max(-110, value.translation.width))) }
                .onEnded { value in if value.translation.width < -70 { onRemove(index) } },
            including: last ? .subviews : .all
        )
        .offset(y: shift(index))
        .animation(held == nil || lifted ? nil : Animation.easeOut(duration: 0.18), value: held.map { target($0.index, $0.by) } ?? -1)
        .zIndex(lifted ? 1 : 0)
        .onChange(of: lifted) { if $0 { UIImpactFeedbackGenerator(style: .light).impactOccurred() } }
    }
}

/// Départ et arrivée, en haut de la carte pendant le choix du véhicule et la recherche.
private struct TripCard: View {
    let pickup: String
    var stops: [String] = []
    let dropoff: String
    var onPickup: (() -> Void)? = nil
    var onDropoff: (() -> Void)? = nil
    /// Avant de commander : ajouter un arrêt, retirer celui de ce rang, ou déplacer une adresse (arrêts puis destination).
    var onAddStop: (() -> Void)? = nil
    var onRemoveStop: ((Int) -> Void)? = nil
    var onMove: ((Int, Int) -> Void)? = nil
    var onClose: (() -> Void)? = nil
    var body: some View {
        HStack(spacing: 10) {
            VStack(spacing: 2) {
                line(Circle().fill(Color.white), pickup, onPickup)
                if let move = onMove, let remove = onRemoveStop, !stops.isEmpty {
                    OrderRows(names: stops + [dropoff], onLast: { onDropoff?() }, onMove: move, onRemove: remove)
                } else {
                    ForEach(Array(stops.enumerated()), id: \.offset) { _, stop in line(Circle().stroke(Color.white, lineWidth: 2.5), stop, nil) }
                    line(RoundedRectangle(cornerRadius: 2).fill(MapMarkColor.red), dropoff, onDropoff)
                }
                if let add = onAddStop {
                    Button(action: add) {
                        HStack(spacing: 10) {
                            Image(systemName: "plus").font(.system(size: 11, weight: .bold)).frame(width: 9)
                            Text("Ajouter un arrêt").font(.system(size: 13.5, weight: .semibold))
                            Spacer(minLength: 0)
                        }.foregroundColor(slate).frame(minHeight: 32).contentShape(Rectangle())
                    }.buttonStyle(TapStyle())
                }
            }
            if let close = onClose { CloseX(close) }
        }
        .padding(.leading, 14).padding(.trailing, onClose == nil ? 14 : 8).padding(.vertical, 6)
        .background(panelBg).clipShape(RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
    private func line<Dot: View>(_ dot: Dot, _ text: String, _ action: (() -> Void)?) -> some View {
        Button { action?() } label: {
            HStack(spacing: 12) {
                dot.frame(width: 9, height: 9)
                Text(text).font(.system(size: 14.5)).foregroundColor(.white).lineLimit(1)
                Spacer(minLength: 0)
            }.frame(minHeight: 32).contentShape(Rectangle())
        }.buttonStyle(TapStyle()).disabled(action == nil)
    }
}

private enum MapMarkColor {
    static let red = Color(sd: 0xFF5C5C)
}

// MARK: - Accueil passager

final class BookingDraft: ObservableObject {
    @Published var pickup: Place?
    @Published var dropoff: Place?
    /// Deux arrêts au maximum, entre le départ et la destination.
    @Published var stops: [Place] = []
    /// Départ rempli tout seul avec la position du client, et l'heure de la mesure. Un départ choisi à la main n'y touche pas.
    var here: Place?
    var hereAt = Date.distantPast
    var followsMe: Bool { pickup != nil && pickup?.lat == here?.lat && pickup?.lng == here?.lng }
    @Published var estimate: JSON?
    @Published var estimating = false
    @Published var vehicle = "economy"
    @Published var payment = "card"
    @Published var favoriteSelected = false
    /// Adresse en cours de modification : « pickup », « dropoff » ou « stop » (nouvel arrêt).
    @Published var picking: String?
    /// Une adresse vient d'être changée : les prix se recalculent.
    @Published var edits = 0
    func edited() { favoriteSelected = false; picking = nil; edits += 1 }
    /// Nouvel ordre des adresses après le départ : la dernière est la destination. Le trajet et le prix sont recalculés.
    func move(_ from: Int, _ to: Int) {
        guard let last = dropoff else { return }
        var all = stops + [last]
        guard from != to, all.indices.contains(from), all.indices.contains(to) else { return }
        all.insert(all.remove(at: from), at: to)
        dropoff = all.removeLast()
        stops = all
        edited()
    }
}

struct WebRiderHomeView: View {
    @EnvironmentObject var model: RiderModel
    @StateObject private var draft = BookingDraft()
    @State private var cancelOpen = false
    @State private var chatOpen = false

    var body: some View {
        ZStack(alignment: .bottom) {
            WebRideMap(pins: pins, route: route, bottomPad: model.ride == nil && draft.estimate != nil ? min(490, UIScreen.main.bounds.height * 0.58) : 120, topPad: topPad).ignoresSafeArea()
            Group {
                if model.ride == nil && !model.loaded {
                    RiderPanel { ProgressView().frame(maxWidth: .infinity, minHeight: 120) }
                } else if let ride = model.ride {
                    if ride.s("status") == "searching" { SearchingPanel(ride: ride) { cancelOpen = true } }
                    else { ActivePanel(ride: ride, onCancel: { cancelOpen = true }, onChat: openChat) }
                } else {
                    BookingPanel(draft: draft).opacity(draft.picking == nil ? 1 : 0).allowsHitTesting(draft.picking == nil)
                }
            }
            .padding(.horizontal, 12).padding(.bottom, 22)
            VStack {
                if let ride = model.ride {
                    TripCard(pickup: ride.o("pickup").s("address"), stops: ride.a("stops").map { $0.s("address") }, dropoff: ride.o("dropoff").s("address"))
                } else if draft.picking == "stop", draft.estimate != nil, !draft.estimating {
                    HStack(alignment: .top, spacing: 8) {
                        AddressField(hint: "Adresse de l’arrêt", auto: true) { if let place = $0 { draft.stops.append(place); draft.edited() } }
                        CloseX { draft.picking = nil }
                    }
                } else if let key = draft.picking, draft.estimate != nil, !draft.estimating {
                    // On écrit la nouvelle adresse sur place ; l'ancienne reste valable tant qu'aucune autre n'est choisie.
                    HStack(alignment: .top, spacing: 8) {
                        RPRoute(pickup: Binding(get: { draft.pickup }, set: { if let place = $0 { draft.pickup = place; draft.edited() } }),
                                dropoff: Binding(get: { draft.dropoff }, set: { if let place = $0 { draft.dropoff = place; draft.edited() } }), start: key)
                        CloseX { draft.picking = nil }
                    }
                } else if model.loaded && draft.estimate != nil && !draft.estimating {
                    TripCard(pickup: draft.pickup?.address ?? "Départ", stops: draft.stops.map { $0.address }, dropoff: draft.dropoff?.address ?? "Destination",
                             onPickup: { draft.picking = "pickup" }, onDropoff: { draft.picking = "dropoff" },
                             onAddStop: draft.stops.count < 2 ? { draft.picking = "stop" } : nil,
                             onRemoveStop: { index in if draft.stops.indices.contains(index) { draft.stops.remove(at: index); draft.edited() } },
                             onMove: { from, to in draft.move(from, to) }) {
                        draft.stops = []; draft.dropoff = nil; draft.estimate = nil; draft.favoriteSelected = false
                    }
                }
                if model.missed && model.ride == nil {
                    ErrorText(message: "Votre course n’a pas pu être confirmée. Réessayez dans quelques instants.")
                        .task { try? await Task.sleep(nanoseconds: 7_000_000_000); model.missed = false }
                }
                Spacer()
            }.padding(.horizontal, 12).padding(.top, 8)
            if let ride = model.ride, let msg = model.lastMessage, !chatOpen {
                VStack { MessageAlert(ride: ride, message: msg, onOpen: openChat) { model.lastMessage = nil }; Spacer() }.padding(12)
            }
        }
        .navigationBarHidden(true)
        .sheet(isPresented: $chatOpen, onDismiss: { model.chatOpen = false }) {
            if let ride = model.ride { ChatView(rideId: ride.s("id"), me: "rider") }
        }
        .sheet(isPresented: $cancelOpen) {
            if let ride = model.ride { CancelSheet(ride: ride).environmentObject(model) }
        }
        .fullScreenCover(item: Binding(get: { model.completed.map { IdentifiedJSON(json: $0) } }, set: { if $0 == nil { model.completed = nil } })) { wrap in
            RideEndView(ride: wrap.json) { model.completed = nil }
        }
    }

    private func openChat() { chatOpen = true; model.chatOpen = true; model.unread = 0; model.lastMessage = nil }

    /// Fiche des adresses : une ligne de 34 points par adresse, plus « Ajouter un arrêt ».
    private var topPad: CGFloat {
        guard !route.isEmpty else { return 40 }
        let stops = model.ride?.a("stops").count ?? draft.stops.count
        let rows = 2 + stops + (model.ride == nil && stops < 2 ? 1 : 0)
        let safe = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first?.windows.first { $0.isKeyWindow }?.safeAreaInsets.top ?? 59
        return safe + 20 + CGFloat(rows) * 34
    }

    private var pins: [RidePin] {
        var out: [RidePin] = []
        if let ride = model.ride {
            let p = ride.o("pickup"), d = ride.o("dropoff"), l = ride.o("driver").o("location")
            if p.has("lat") { out.append(RidePin(kind: .pickup, coordinate: CLLocationCoordinate2D(latitude: p.d("lat"), longitude: p.d("lng")))) }
            for s in ride.a("stops") where s.has("lat") && !s.has("leftAt") { out.append(RidePin(kind: .stop, coordinate: CLLocationCoordinate2D(latitude: s.d("lat"), longitude: s.d("lng")))) }
            if d.has("lat") { out.append(RidePin(kind: .dropoff, coordinate: CLLocationCoordinate2D(latitude: d.d("lat"), longitude: d.d("lng")))) }
            if l.has("lat") { out.append(RidePin(kind: .car, coordinate: CLLocationCoordinate2D(latitude: l.d("lat"), longitude: l.d("lng")))) }
        } else {
            if let p = draft.pickup { out.append(RidePin(kind: .pickup, coordinate: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lng))) }
            for s in draft.stops { out.append(RidePin(kind: .stop, coordinate: CLLocationCoordinate2D(latitude: s.lat, longitude: s.lng))) }
            if let d = draft.dropoff { out.append(RidePin(kind: .dropoff, coordinate: CLLocationCoordinate2D(latitude: d.lat, longitude: d.lng))) }
        }
        return out
    }

    private var route: [CLLocationCoordinate2D] {
        if let ride = model.ride {
            let live = geometry(ride.o("liveRoute")["geometry"])
            if !live.isEmpty { return live }
            return ["searching", "in_progress"].contains(ride.s("status")) ? geometry(ride.o("route")["geometry"]) : []
        }
        return geometry(draft.estimate?.o("route")["geometry"])
    }
}

// MARK: - Volet de commande

private struct BookingPanel: View {
    @EnvironmentObject var model: RiderModel
    @ObservedObject var draft: BookingDraft
    @ObservedObject private var flow = RiderFlow.shared
    @State private var places: JSON = [:]
    /// Voyager : champs d'adresse et logos ouverts sur la carte.
    @State private var opened = false
    @State private var setting = ""
    @State private var locating = false
    @State private var booking = false
    /// Départ relu par le client quand le GPS ne répond pas.
    @State private var confirmedLat: Double?
    @State private var card: String?
    @State private var cardForm: PayForm?
    @State private var error = ""

    var body: some View {
        let est = draft.estimate
        let favorite = est?.o("favorite") ?? [:]
        let favoriteChosen = draft.favoriteSelected && favorite.s("status") == "available" && favorite.has("fare")
        let fare: JSON? = favoriteChosen ? favorite.o("fare") : est?.o("estimates").o(draft.vehicle)
        return Group {
            if let est = est, !draft.estimating {
                RiderPanel(inset: 8, maxHeight: max(190, UIScreen.main.bounds.height - 360)) {
                    if !favorite.s("id").isEmpty {
                        favoriteRow(favorite, chosen: favoriteChosen)
                    }
                    ForEach(vehicles.filter { est.o("estimates").has($0.0) }, id: \.0) { item in vehicleRow(item, est, favoriteChosen: favoriteChosen) }
                    if let fare = fare { details(est.o("route"), fare).padding(.top, 7) }
                } footer: {
                    VStack(spacing: 8) {
                        payment
                        ErrorText(message: error)
                        bookButton(label: draft.payment == "card" ? "Payer et réserver" : "Commander et payer",
                                   amount: euro(fare?.d("total") ?? 0), enabled: !booking) { book(favoriteChosen: favoriteChosen, favorite: favorite) }
                        Button { AppPage.open("https://strasdrive.fr/terms") } label: {
                            Text("Prix TTC garanti · Conditions d’annulation applicables").font(.system(size: 11.5)).foregroundColor(slate).lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity)
                        }.buttonStyle(TapStyle())
                    }.padding(.horizontal, 8).padding(.bottom, 11)
                }
            } else {
                VoyagerPanel(draft: draft, places: places, opened: $opened, setting: $setting, busy: draft.estimating || (locating && draft.dropoff != nil), error: error,
                             onGo: go, onPickup: { draft.pickup = $0; if draft.dropoff != nil { opened = false; estimate() } }, onSave: savePlace)
                    .onChange(of: opened) { if $0 { setting = ""; if draft.pickup == nil && !locating { locate() } } }
            }
        }
        .onAppear { if draft.pickup == nil { locate() } }
        // App rouverte ailleurs : le départ suit le client au lieu de rester à l'ancien endroit.
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            if draft.followsMe, Date().timeIntervalSince(draft.hereAt) > 60 { Task { _ = await checkHere() } }
        }
        .task { await loadCard(); await loadPlaces() }
        .onSaved("/rider/cards") { if $0.path != "/rider/cards/setup" { Task { await loadCard() } } }
        .onSaved("/riders/me/places") { _ in Task { await loadPlaces() } }
        // Chauffeur favori ajouté ou retiré ailleurs : la liste des véhicules se recalcule.
        .onSaved("/riders/me/favorite", "/private-clients/") { _ in if draft.estimate != nil && !booking { estimate() } }
        .task(id: draft.estimate?.o("favorite").s("id") ?? "") { await followFavorite(draft.estimate?.o("favorite").s("id") ?? "") }
        .onChange(of: flow.tab) { if $0 == 0 { arrive() } }
        .sheet(item: $cardForm) { f in PaySheet(form: f) { id in saveCard(id) } }
        .onChange(of: draft.edits) { _ in estimate() }
    }

    /// Un véhicule par ligne : icône, nom, temps d'arrivée, prix.
    private func vehicleRow(_ item: (String, String, String), _ est: JSON, favoriteChosen: Bool) -> some View {
        let type = item.0, fare = est.o("estimates").o(type)
        let on = !favoriteChosen && draft.vehicle == type
        return Button { withAnimation(.easeOut(duration: 0.15)) { draft.favoriteSelected = false; draft.vehicle = type } } label: {
            HStack(spacing: 12) {
                Image(systemName: ["pet": "pawprint", "xl": "person.3", "comfort": "star"][type] ?? "car").font(.system(size: 17)).foregroundColor(.white).frame(width: 30)
                Text(item.1).font(.system(size: 15.5, weight: .semibold)).foregroundColor(.white).lineLimit(1)
                Spacer(minLength: 6)
                if fare.d("discount") > 0 && fare.d("priceEndingDiscount") <= 0 { Text(euro(fare.d("originalTotal"))).font(.system(size: 12)).strikethrough().foregroundColor(slate) }
                Text(euro(fare.d("total"))).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
            }
            .padding(.horizontal, 12).frame(minHeight: 46)
            .background(RoundedRectangle(cornerRadius: 14).fill(on ? Color(sd: 0x1C1C1F) : Color.clear))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(on ? Color.white : Color.clear, lineWidth: 2).padding(1))
            .contentShape(Rectangle())
        }.buttonStyle(TapStyle()).accessibilityLabel("\(item.1), \(euro(fare.d("total")))\(on ? ", choisi" : "")")
    }

    /// Trajet et remise : tout ce qu'il faut savoir avant de payer, en petit.
    private func details(_ route: JSON, _ fare: JSON) -> some View {
        VStack(spacing: 4) {
            Text("\(kmLabel(route.d("distanceMeters"))) · \(route.b("approximate") ? "~" : "")\(durationShort(route.d("durationSeconds"))) de trajet · arrivée vers \(clockIn(route.d("durationSeconds")))\(route.b("approximate") ? " (approximatif)" : "")")
            if fare.d("discount") > 0 {
                Text("\(fare.d("priceEndingDiscount") > 0 ? "Ajustement du prix" : "Remise de \(Int((fare.d("discountRate") * 100).rounded())) %") : −\(euro(fare.d("discount")))").foregroundColor(.white)
            }
        }.font(.system(size: 12.5)).foregroundColor(slate).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity)
    }

    /// Carte ou espèces, toujours visibles.
    private var payment: some View {
        let left = draft.estimate?.d("remaining") ?? 0
        var options = [("card", card.map { "Carte ·· \($0.suffix(4))" } ?? "Carte", "creditcard"), ("cash", "Espèces", "banknote")]
        // Reste d'une ancienne recharge, proposé seulement s'il couvre la course.
        if left > 0, left >= (draft.estimate?.o("estimates").o(draft.vehicle).d("total") ?? .infinity) { options.append(("wallet", "Solde", "wallet.pass")) }
        return RPSegment(options: options, value: $draft.payment)
    }

    private func favoriteRow(_ favorite: JSON, chosen: Bool) -> some View {
        let free = favorite.s("status") == "available" && favorite.has("fare")
        return Button { draft.favoriteSelected.toggle() } label: {
            HStack(spacing: 11) {
                WebAvatar(name: favorite.s("name"), url: favorite.s("avatar"), size: 32)
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 5) {
                        Text(favorite.s("name", "Votre chauffeur")).font(.system(size: 15, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        Image(systemName: "heart.fill").font(.system(size: 11)).foregroundColor(.white)
                    }
                    FavoriteState(state: favorite.s("status", "offline"), minutes: favorite.has("etaMinutes") ? favorite.i("etaMinutes") : nil)
                }
                Spacer()
                if favorite.has("fare") { Text(euro(favorite.o("fare").d("total"))).font(.system(size: 15, weight: .bold)).foregroundColor(.white) }
            }
            .padding(.horizontal, 12).padding(.vertical, 5).frame(minHeight: 46)
            .background(RoundedRectangle(cornerRadius: 14).fill(chosen ? Color(sd: 0x1C1C1F) : Color.clear))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(chosen ? Color.white : Color.clear, lineWidth: 2).padding(1))
            .contentShape(Rectangle())
            .opacity(free ? 1 : 0.6)
        }.buttonStyle(TapStyle()).disabled(!free)
    }

    private func bookButton(label: String, amount: String?, enabled: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if booking { ProgressView().progressViewStyle(CircularProgressViewStyle(tint: .black)) }
                else {
                    if draft.payment == "card" { Image(systemName: "creditcard").font(.system(size: 16)) }
                    Text(amount.map { "\(label) · \($0)" } ?? label).font(.system(size: 16, weight: .bold)).lineLimit(1).minimumScaleFactor(0.8)
                }
            }
            .foregroundColor(.black).frame(maxWidth: .infinity, minHeight: 50)
            .background(Capsule().fill(Color.white))
            .opacity(enabled || booking ? 1 : 0.5)
        }.buttonStyle(TapStyle()).disabled(!enabled)
    }

    private func estimate() {
        guard let p = draft.pickup, let d = draft.dropoff else { draft.estimate = nil; return }
        draft.estimating = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/rides/estimate", body: ["pickup": ["lat": p.lat, "lng": p.lng], "dropoff": ["lat": d.lat, "lng": d.lng], "stops": draft.stops.map { $0.payload }])
                if res.has("estimates") {
                    draft.estimate = res
                    let free = res.o("favorite").s("status") == "available" && res.o("favorite").has("fare")
                    if !free { draft.favoriteSelected = false } else if flow.favorite { draft.favoriteSelected = true }
                    flow.favorite = false
                    if !res.o("estimates").has(draft.vehicle), let first = vehicles.first(where: { res.o("estimates").has($0.0) }) { draft.vehicle = first.0 }
                } else { draft.estimate = nil; error = res.s("error", "Impossible d’estimer le tarif — réessayez dans un instant") }
            } catch { draft.estimate = nil; self.error = error.localizedDescription }
            draft.estimating = false
        }
    }

    /// Raccourci : l'arrivée est connue, le départ est la position du client.
    private func go(_ place: Place) {
        opened = false; draft.stops = []; draft.dropoff = place; draft.favoriteSelected = false
        if draft.pickup != nil, !draft.followsMe || Date().timeIntervalSince(draft.hereAt) < 60 { estimate() } else { locate() }
    }

    /// Retour sur Voyager depuis un autre onglet : trajet à refaire, ou commande avec le chauffeur favori.
    private func arrive() {
        Task { await loadPlaces() }
        guard model.ride == nil else { flow.again = nil; flow.favorite = false; return }
        if let trip = flow.again {
            flow.again = nil
            draft.pickup = trip.pickup ?? draft.pickup; draft.stops = trip.stops; draft.dropoff = trip.dropoff
            estimate()
        } else if flow.favorite, draft.estimate == nil { opened = true }
    }

    /// Maison ou Travail : enregistrée sur le compte, puis utilisée tout de suite.
    private func savePlace(_ key: String, _ place: Place) {
        Task {
            do { places = try await NativeAPI.shared.call("POST", "/riders/me/places", body: ["key": key, "place": place.payload]); go(place) } catch { self.error = error.localizedDescription }
        }
    }

    private func loadPlaces() async {
        if let res = try? await NativeAPI.shared.call("GET", "/riders/me/places") { places = res }
    }

    /// Libre, en course ou hors ligne : l'état du favori suit pendant que le client choisit.
    private func followFavorite(_ id: String) async {
        guard !id.isEmpty else { return }
        while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: 8_000_000_000)
            guard !Task.isCancelled, let p = draft.pickup, draft.estimate != nil,
                  let live = try? await NativeAPI.shared.call("GET", "/riders/me/favorite/location?lat=\(p.lat)&lng=\(p.lng)"), live.s("driverId") == id, var est = draft.estimate else { continue }
            var favorite = est.o("favorite")
            guard favorite.s("id") == id else { continue }
            favorite["status"] = live.s("availability", "offline")
            if live.has("etaMinutes") { favorite["etaMinutes"] = live.i("etaMinutes") }
            est["favorite"] = favorite
            draft.estimate = est
            if favorite.s("status") != "available" { draft.favoriteSelected = false }
        }
    }

    private func locate() {
        locating = true
        NativeLocation.shared.start(background: false)
        Task {
            guard let here = await NativeLocation.shared.here() else { locating = false; if draft.dropoff != nil { error = "Position introuvable. Écrivez votre adresse de départ."; opened = true }; return }
            await startFrom(here)
            locating = false
        }
    }

    private func startFrom(_ here: CLLocation) async {
        var address = "Position actuelle"
        if let res = try? await NativeAPI.shared.call("GET", "/geo/search?reverse=1&lat=\(here.coordinate.latitude)&lng=\(here.coordinate.longitude)"), let first = res.a("results").first {
            address = first.s("address", address)
        }
        let place = Place(name: address, address: address, lat: here.coordinate.latitude, lng: here.coordinate.longitude)
        draft.here = place; draft.hereAt = Date(); draft.pickup = place
        estimate()
    }

    /// Le départ est-il toujours là où se trouve le client ? Sinon il est corrigé et le prix recalculé. nil : pas de GPS.
    private func checkHere() async -> Bool? {
        guard let old = draft.pickup, let here = await NativeLocation.shared.here() else { return nil }
        guard draft.followsMe else { return true }
        if here.distance(from: CLLocation(latitude: old.lat, longitude: old.lng)) <= max(150, here.horizontalAccuracy * 2) { draft.hereAt = Date(); return true }
        await startFrom(here)
        return false
    }

    private func book(favoriteChosen: Bool, favorite: JSON) {
        guard let p = draft.pickup, let d = draft.dropoff else { return }
        booking = true; error = ""
        Task {
            if draft.followsMe {
                let ok = await checkHere()
                if ok != true {
                    // Une seule fois sans GPS : le client a relu l'adresse, il décide.
                    let again = ok == nil && confirmedLat == p.lat
                    confirmedLat = ok == nil ? p.lat : nil
                    if !again { error = ok == nil ? "Position GPS non confirmée. Vérifiez l’adresse de départ, puis touchez encore une fois." : "Votre position a changé : le départ est corrigé. Vérifiez le prix, puis commandez."; booking = false; return }
                }
            }
            do {
                // Payer par carte sans carte enregistrée : le formulaire s'ouvre ici, puis la course part toute seule.
                if draft.payment == "card" {
                    await loadCard()
                    if card == nil {
                        cardForm = try await RiderCards.form()
                        booking = false
                        return
                    }
                }
                let res = try await NativeAPI.shared.call("POST", "/rides", body: [
                    "pickup": p.payload, "dropoff": d.payload, "stops": draft.stops.map { $0.payload }, "vehicleType": favoriteChosen ? favorite.s("vehicleType") : draft.vehicle,
                    "paymentMethod": draft.payment, "favorite": favoriteChosen, "deviceKey": InstallKey.value,
                ])
                if res.has("ride") { model.ride = res.o("ride"); draft.stops = [] }
                model.unread = 0; model.lastMessage = nil
                await model.refresh()
            } catch { self.error = error.localizedDescription }
            booking = false
        }
    }

    private func loadCard() async {
        guard let cards = try? await NativeAPI.shared.call("GET", "/rider/cards").a("cards") else { return }
        card = (cards.first { $0.b("is_default") } ?? cards.first).map { RiderCards.label($0) }
    }

    private func saveCard(_ id: String) {
        booking = true; error = ""
        Task {
            do { try await RiderCards.save(id); await loadCard() } catch { self.error = error.localizedDescription }
            booking = false
            guard self.error.isEmpty, card != nil else { return }
            let favorite = draft.estimate?.o("favorite") ?? [:]
            book(favoriteChosen: draft.favoriteSelected && favorite.s("status") == "available" && favorite.has("fare"), favorite: favorite)
        }
    }
}

// MARK: - Voyager : destination, raccourcis et page « Votre trajet »

/// Voyager : un seul bouton. Au toucher, le clavier, le départ, l'arrivée et quatre logos apparaissent sur la carte.
private struct VoyagerPanel: View {
    @ObservedObject var draft: BookingDraft
    let places: JSON
    @Binding var opened: Bool
    /// Adresse à enregistrer : « home », « work » ou vide.
    @Binding var setting: String
    let busy: Bool
    let error: String
    let onGo: (Place) -> Void
    let onPickup: (Place) -> Void
    let onSave: (String, Place) -> Void
    @State private var problem = ""
    static let station = Place(name: "Gare de Strasbourg", address: "Gare de Strasbourg", lat: 48.5851, lng: 7.7346)
    static let airport = Place(name: "Aéroport de Strasbourg · SXB", address: "Aéroport de Strasbourg · SXB", lat: 48.5385, lng: 7.6282)

    var body: some View {
        VStack(spacing: 10) {
            ErrorText(message: problem.isEmpty ? error : problem)
            if busy {
                HStack(spacing: 10) { ProgressView().tint(.white); Text("Calcul de votre trajet…").font(.system(size: 15, weight: .semibold)).foregroundColor(.white) }
                    .frame(maxWidth: .infinity, minHeight: 50).background(Capsule().fill(panelBg)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
            } else if opened { open } else {
                Button { problem = ""; opened = true } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "magnifyingglass").font(.system(size: 16, weight: .bold))
                        Text("Où allez-vous ?").font(.system(size: 16, weight: .bold))
                    }.foregroundColor(.white).frame(maxWidth: .infinity, minHeight: 50).background(Capsule().fill(panelBg)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
                }.buttonStyle(TapStyle())
            }
        }
    }

    private var open: some View {
        VStack(spacing: 10) {
            if setting.isEmpty {
                RPRoute(pickup: Binding(get: { draft.pickup }, set: { if let place = $0 { onPickup(place) } else { draft.pickup = nil } }),
                        dropoff: Binding(get: { draft.dropoff }, set: { if let place = $0 { onGo(place) } else { draft.dropoff = nil } }),
                        start: "dropoff", plain: true, close: { problem = ""; opened = false }, below: AnyView(logos)) { problem = $0 }
            } else {
                HStack(spacing: 12) {
                    RPIcon(icon: setting == "home" ? "house" : "briefcase")
                    RPText(title: setting == "home" ? "Adresse de la maison" : "Adresse du travail")
                    RPSmall(title: "Annuler") { setting = "" }
                }.padding(.horizontal, 4)
                AddressField(hint: "Écrivez l’adresse", auto: true) { if let place = $0 { let key = setting; setting = ""; onSave(key, place) } }.id(setting)
            }
        }
        .padding(10).background(panelBg).clipShape(RoundedRectangle(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }

    private var logos: some View {
        HStack(spacing: 0) {
            saved("home", "Maison", "house")
            saved("work", "Travail", "briefcase")
            logo("Gare", "tram.fill") { onGo(Self.station) }
            logo("Aéroport", "airplane") { onGo(Self.airport) }
        }
    }
    /// Appui long : changer l'adresse enregistrée.
    private func saved(_ key: String, _ name: String, _ icon: String) -> some View {
        let place = RiderFlow.place(places.o(key))
        return logo(name, icon) { if let place = place { onGo(place) } else { setting = key } }
            .contextMenu { Button { setting = key } label: { Label(place == nil ? "Ajouter l’adresse" : "Changer l’adresse", systemImage: "pencil") } }
    }
    private func logo(_ name: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 18)).foregroundColor(.white).frame(width: 48, height: 48).background(Circle().fill(Color(sd: 0x242428)))
                .frame(maxWidth: .infinity).contentShape(Rectangle())
        }.buttonStyle(TapStyle()).accessibilityLabel(name)
    }
}

// MARK: - Recherche du chauffeur

private struct SearchingPanel: View {
    let ride: JSON
    let onCancel: () -> Void
    var body: some View {
        RiderPanel(inset: 12) {
            // Place du chauffeur : sa photo, son nom et sa voiture arrivent ici dès qu'il accepte.
            HStack(spacing: 13) {
                ShimmerFill().frame(width: 56, height: 56).clipShape(Circle())
                VStack(alignment: .leading, spacing: 10) {
                    ShimmerFill().frame(width: 120, height: 12).clipShape(Capsule())
                    ShimmerFill().frame(width: 76, height: 12).clipShape(Capsule())
                }
                Spacer()
                ShimmerFill().frame(width: 62, height: 28).clipShape(RoundedRectangle(cornerRadius: 8))
            }
            .padding(14).background(RoundedRectangle(cornerRadius: 16).fill(Color(sd: 0x141416))).accessibilityHidden(true)
            Text("Recherche en cours").font(.system(size: 17, weight: .bold)).foregroundColor(.white).frame(maxWidth: .infinity).padding(.top, 16)
            Button(action: onCancel) {
                Text("Annuler").font(.system(size: 15.5, weight: .semibold)).foregroundColor(slate).frame(maxWidth: .infinity, minHeight: 46).contentShape(Rectangle())
            }.buttonStyle(TapStyle()).padding(.top, 4)
        } footer: { EmptyView() }
    }
}

/// Reflet clair qui traverse un bloc vide.
private struct ShimmerFill: View {
    var body: some View {
        TimelineView(.animation) { tl in
            let t = tl.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.6) / 1.6
            LinearGradient(gradient: Gradient(colors: [Color(sd: 0x242428), Color(sd: 0x4A4A50), Color(sd: 0x242428)]),
                           startPoint: UnitPoint(x: t * 3 - 1.5, y: 0.4), endPoint: UnitPoint(x: t * 3 - 0.5, y: 0.6))
        }
    }
}

// MARK: - Course en cours

private struct ActivePanel: View {
    @EnvironmentObject var model: RiderModel
    @ObservedObject private var calls = CallCenter.shared
    let ride: JSON
    let onCancel: () -> Void
    let onChat: () -> Void
    @State private var copied = false
    @State private var opened = false
    @State private var safety = false
    @State private var report = false
    @State private var badgeOpen = false
    @State private var adding = false
    @State private var note = ""
    @State private var error = ""

    var body: some View {
        let status = ride.s("status")
        let live = ride.o("liveRoute")
        let toDestination = status == "in_progress"
        let hasLive = (status == "accepted" || toDestination) && live.has("durationSeconds")
        return RiderPanel(inset: 16) {
            VStack(alignment: .leading, spacing: 14) {
                stages(status, live, hasLive: hasLive)
                HStack(alignment: .firstTextBaseline) {
                    Text(title(status)).font(.system(size: 20, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.75)
                    Spacer(minLength: 10)
                    Text(minutes(status, live, hasLive: hasLive)).font(.system(size: 20, weight: .bold)).foregroundColor(.white).fixedSize()
                }.padding(.top, -3)
                if status == "queued" { Text("Il termine une course à proximité, puis il vient vers vous.").font(.system(size: 13.5)).foregroundColor(slate).padding(.top, -8) }
                if ride.has("driver") { driverRow }
                HStack {
                    Text("Prix de la course · \(paymentLabel(ride.o("payment").s("method")))").font(.system(size: 14.5)).foregroundColor(slate).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer(minLength: 8)
                    Text(euro(ride.o("fare").d("total"))).font(.system(size: 19, weight: .bold)).foregroundColor(.white).fixedSize()
                }
                if ride.has("stopRequest") { waitingStop(ride.o("stopRequest")) }
                if !note.isEmpty { Text(note).font(.system(size: 14)).foregroundColor(.white).fixedSize(horizontal: false, vertical: true) }
                ErrorText(message: error)
                actions(status)
                if opened { drawer(status, live, hasLive: hasLive) }
            }
        } footer: { EmptyView() }
        .background(Color.clear.sheet(isPresented: $badgeOpen) { DriverBadgeInfo(driver: ride.o("driver")) })
        .background(Color.clear.sheet(isPresented: $safety) { RiderSafetyView(ride: ride) })
        .background(Color.clear.sheet(isPresented: $report) { RiderReportView(ride: ride) })
        .background(Color.clear.sheet(isPresented: $adding) { AddStopView(ride: ride).environmentObject(model) })
        // Réponse du chauffeur : dite une fois, puis elle s'efface.
        .task(id: ride.o("stopAnswer").s("id")) {
            let answer = ride.o("stopAnswer"), key = "strasdrive.stop.answer"
            guard !answer.s("id").isEmpty, UserDefaults.standard.string(forKey: key) != answer.s("id") else { return }
            UserDefaults.standard.set(answer.s("id"), forKey: key)
            note = answer.s("state") == "accepted" ? "Arrêt ajouté. Le nouveau prix est affiché." : answer.s("state") == "payment" ? "Paiement refusé : l’arrêt n’est pas ajouté." : "Votre chauffeur ne peut pas faire cet arrêt. Le prix ne change pas."
            try? await Task.sleep(nanoseconds: 9_000_000_000)
            note = ""
        }
    }

    /// Demande envoyée : le chauffeur a deux minutes pour répondre.
    private func waitingStop(_ request: JSON) -> some View {
        HStack(spacing: 12) {
            ProgressView().tint(.white)
            VStack(alignment: .leading, spacing: 2) {
                Text("Demande envoyée au chauffeur").font(.system(size: 14.5, weight: .semibold)).foregroundColor(.white)
                Text("\(shortAddress(request.s("address"))) · nouveau prix \(euro(request.d("total")))").font(.system(size: 13)).foregroundColor(slate).lineLimit(1)
            }
            Spacer(minLength: 4)
            Button {
                error = ""
                Task {
                    do { _ = try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/stop", body: ["action": "cancel"]); await model.refresh() } catch { self.error = error.localizedDescription }
                }
            } label: { Text("Annuler").font(.system(size: 14, weight: .semibold)).foregroundColor(slate).frame(minHeight: 44).contentShape(Rectangle()) }.buttonStyle(TapStyle())
        }
        .padding(.horizontal, 14).padding(.vertical, 4).background(RoundedRectangle(cornerRadius: 16).fill(Color(sd: 0x141416)))
    }

    private func title(_ status: String) -> String {
        if status == "in_progress" {
            if stopHere(ride) != nil { return "Arrêt en cours" }
            if stopNext(ride) != nil { return "Vers l’arrêt" }
        }
        return ["queued": "Chauffeur réservé", "accepted": "En route", "arrived": "Votre chauffeur est là", "in_progress": "Vers la destination"][status] ?? ""
    }
    private func minutes(_ status: String, _ live: JSON, hasLive: Bool) -> String {
        if status == "queued" {
            let wait = ride.o("chaining").d("estimatedPickupWaitSeconds")
            return wait > 0 ? "\(max(1, Int((wait / 60).rounded()))) min" : ""
        }
        if stopHere(ride) != nil { return "" }
        return hasLive ? "\(live.b("approximate") ? "~" : "")\(max(1, Int((live.d("durationSeconds") / 60).rounded()))) min" : ""
    }

    /// Quatre traits : accepté, en route, arrivé, en course.
    private func stages(_ status: String, _ live: JSON, hasLive: Bool) -> some View {
        let step = ["queued": 0, "accepted": 1, "arrived": 2, "in_progress": 3][status] ?? 0
        let total = max(1, status == "in_progress" ? ride.o("route").d("distanceMeters") : 3000)
        let part = hasLive ? min(0.96, max(0.08, 1 - live.d("distanceMeters") / total)) : 0.08
        return HStack(spacing: 6) {
            ForEach(0..<4, id: \.self) { i in
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color(sd: 0x2F2F33))
                        Capsule().fill(Color.white).frame(width: geo.size.width * CGFloat(i < step ? 1 : (i > step ? 0 : (step == 1 || step == 3 ? part : 1))))
                    }
                }.frame(height: 5)
            }
        }
        .animation(.easeInOut(duration: 0.9), value: part).animation(.easeInOut(duration: 0.5), value: step)
        .accessibilityHidden(true)
    }

    private var driverRow: some View {
        let driver = ride.o("driver"), v = driver.o("vehicle"), badge = driver.o("badge")
        return HStack(spacing: 12) {
            Button { badgeOpen = true } label: {
                WebAvatar(name: driver.s("name"), url: driver.s("avatar"))
                    .overlay(Group {
                        if badge.i("threshold") > 0 {
                            StarBadge(threshold: badge.i("threshold"), size: 25).frame(width: 31, height: 31).background(Circle().fill(Color.black)).overlay(Circle().stroke(Color(sd: 0x2F2F33), lineWidth: 1)).offset(x: 8, y: 6)
                        }
                    }, alignment: .bottomTrailing)
            }.buttonStyle(PlainButtonStyle()).disabled(badge.i("threshold") == 0)
            VStack(alignment: .leading, spacing: 2) {
                Text(driver.s("name", "Chauffeur")).font(.system(size: 17, weight: .bold)).foregroundColor(.white).lineLimit(1)
                Text("★ \(String(format: "%.2f", driver.d("rating", 5)).replacingOccurrences(of: ".", with: ","))\(driver.i("ratingCount") == 0 ? " · Nouveau" : badge.s("name").isEmpty ? "" : " · " + badge.s("name"))")
                    .font(.system(size: 13, weight: .semibold)).foregroundColor(.white).lineLimit(1)
            }
            Spacer(minLength: 6)
            VStack(alignment: .trailing, spacing: 5) {
                if !v.s("plate").isEmpty { PlateTag(text: v.s("plate")) }
                Text([v.s("make"), v.s("model"), v.s("color")].filter { !$0.isEmpty }.joined(separator: " ")).font(.system(size: 12.5)).foregroundColor(slate).lineLimit(1).minimumScaleFactor(0.8)
            }
        }
    }

    private func actions(_ status: String) -> some View {
        HStack(spacing: 10) {
            if (status == "accepted" || status == "arrived") && !ride.s("pin").isEmpty {
                Button {
                    UIPasteboard.general.string = ride.s("pin"); copied = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { copied = false }
                } label: {
                    HStack(spacing: 10) {
                        Text(copied ? "Copié" : "Code").font(.system(size: 14)).foregroundColor(slate)
                        Text(ride.s("pin")).font(.system(size: 20, weight: .heavy)).tracking(4).foregroundColor(.white)
                    }.lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: 48).background(Capsule().fill(Color(sd: 0x141416))).contentShape(Capsule())
                }.buttonStyle(TapStyle()).accessibilityLabel("Code \(ride.s("pin")), appuyer pour copier")
            } else {
                Button { safety = true } label: {
                    HStack(spacing: 8) { Image(systemName: "checkmark.shield").font(.system(size: 16)); Text("Sécurité").font(.system(size: 15, weight: .semibold)) }
                        .foregroundColor(.white).frame(maxWidth: .infinity, minHeight: 48).background(Capsule().fill(Color(sd: 0x141416))).contentShape(Capsule())
                }.buttonStyle(TapStyle())
            }
            if status != "queued" {
                Button(action: onChat) {
                    round("message", on: model.unread > 0)
                        .overlay(Group {
                            if model.unread > 0 { Text("\(min(9, model.unread))").font(.system(size: 11, weight: .bold)).foregroundColor(.white).frame(width: 19, height: 19).background(Circle().fill(Color(sd: 0xFF5C5C))).offset(x: 3, y: -3) }
                        }, alignment: .topTrailing)
                }.buttonStyle(TapStyle()).accessibilityLabel(model.unread > 0 ? "\(model.unread) nouveaux messages" : "Message au chauffeur")
                Button { CallCenter.shared.start(ride: ride.s("id"), me: "rider") } label: { round("phone").opacity(calls.active ? 0.45 : 1) }
                    .buttonStyle(TapStyle()).disabled(calls.active).accessibilityLabel("Appeler le chauffeur")
            }
            Button { withAnimation(.easeInOut(duration: 0.25)) { opened.toggle() } } label: { round(opened ? "chevron.down" : "chevron.up") }
                .buttonStyle(TapStyle()).accessibilityLabel(opened ? "Fermer les détails" : "Voir les détails")
        }
    }

    private func round(_ icon: String, on: Bool = false) -> some View {
        Image(systemName: icon).font(.system(size: 18, weight: .medium)).foregroundColor(on ? .black : .white).frame(width: 48, height: 48)
            .background(Circle().fill(on ? Color.white : Color(sd: 0x1A1A1D))).overlay(Circle().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }

    /// Le reste, derrière la flèche.
    private func drawer(_ status: String, _ live: JSON, hasLive: Bool) -> some View {
        let route = ride.o("route")
        return VStack(spacing: 0) {
            line("point.topleft.down.curvedto.point.bottomright.up", "Trajet", "\(kmLabel(route.d("distanceMeters"))) · \(route.b("approximate") ? "~" : "")\(durationShort(route.d("durationSeconds")))")
            if hasLive { line("clock", status != "in_progress" ? "Chauffeur là" : live.s("target") == "stop" ? "Arrivée à l’arrêt" : "Arrivée à destination", "vers \(clockIn(live.d("durationSeconds")))\(live.b("approximate") ? " environ" : "")") }
            if status == "accepted" || status == "arrived" { Button { safety = true } label: { line("checkmark.shield", "Sécurité") }.buttonStyle(TapStyle()) }
            // Deux arrêts au maximum, une demande à la fois.
            if status != "queued", ride.a("stops").count < 2, !ride.has("stopRequest") {
                Button { note = ""; error = ""; adding = true } label: { line("plus", "Ajouter un arrêt") }.buttonStyle(TapStyle())
            }
            Button { report = true } label: { line("flag", "Signaler un problème") }.buttonStyle(TapStyle())
            if status != "in_progress" {
                Button(action: onCancel) { line("xmark", "Annuler la course", status == "arrived" ? "3,00 € de frais" : "", color: Color(sd: 0xFF5C5C)) }.buttonStyle(TapStyle())
            }
        }
    }

    private func line(_ icon: String, _ label: String, _ value: String = "", color: Color = .white) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon).font(.system(size: 16)).frame(width: 22)
            Text(label).font(.system(size: 15, weight: .semibold))
            Spacer(minLength: 8)
            Text(value).font(.system(size: 14)).foregroundColor(slate).lineLimit(1)
        }
        .foregroundColor(color).frame(minHeight: 46).contentShape(Rectangle())
        .overlay(Rectangle().fill(Color(sd: 0x242428)).frame(height: 1), alignment: .top)
    }

}

/// Ajouter un arrêt pendant la course : l'adresse, le nouveau prix, puis la demande part au chauffeur.
private struct AddStopView: View {
    @EnvironmentObject var model: RiderModel
    @Environment(\.presentationMode) private var presentation
    let ride: JSON
    @State private var place: Place?
    @State private var quote: JSON?
    @State private var busy = false
    @State private var error = ""

    var body: some View {
        ZStack {
            panelBg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HStack {
                        Text("Ajouter un arrêt").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                        Spacer(minLength: 8)
                        CloseX { presentation.wrappedValue.dismiss() }
                    }
                    AddressField(hint: "Adresse de l’arrêt", place: place, auto: true) { picked in
                        place = picked; quote = nil; error = ""
                        if picked != nil { price() }
                    }
                    if let q = quote {
                        VStack(spacing: 10) {
                            HStack { Text("Supplément").foregroundColor(slate); Spacer(); Text("+\(euro(q.d("extra")))").foregroundColor(.white) }
                            HStack { Text("Temps en plus").foregroundColor(slate); Spacer(); Text("+\(max(1, q.i("minutes"))) min").foregroundColor(.white) }
                            HStack { Text("Nouveau prix").foregroundColor(.white); Spacer(); Text(euro(q.d("total"))).font(.system(size: 20, weight: .bold)).foregroundColor(.white) }
                        }.font(.system(size: 15.5)).padding(16).background(RoundedRectangle(cornerRadius: 18).fill(Color(sd: 0x141416)))
                        Text("3 minutes d’attente offertes à l’arrêt. Votre chauffeur doit accepter ; sinon, le prix ne change pas.").font(.system(size: 13.5)).foregroundColor(slate).fixedSize(horizontal: false, vertical: true)
                    }
                    ErrorText(message: error)
                    if busy && quote == nil { ProgressView().tint(.white).frame(maxWidth: .infinity) }
                    if quote != nil {
                        Button(action: send) {
                            Group { if busy { ProgressView().tint(.black) } else { Text("Demander au chauffeur").font(.system(size: 16, weight: .bold)) } }
                                .foregroundColor(.black).frame(maxWidth: .infinity, minHeight: 50).background(Capsule().fill(Color.white))
                        }.buttonStyle(TapStyle()).disabled(busy)
                    }
                }.padding(20)
            }
        }.preferredColorScheme(.dark)
    }

    private func call(_ action: String, total: Double? = nil) async throws -> JSON {
        var body: JSON = ["action": action, "stop": place?.payload ?? [:]]
        if let total = total { body["total"] = total }
        return try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/stop", body: body)
    }
    private func price() {
        let asked = place
        busy = true
        Task {
            do { let res = try await call("quote"); if asked == place { quote = res.o("quote") } } catch { if asked == place { self.error = error.localizedDescription } }
            if asked == place { busy = false }
        }
    }
    private func send() {
        guard let q = quote else { return }
        busy = true; error = ""
        Task {
            do {
                let res = try await call("request", total: q.d("total"))
                if res.b("changed") { quote = res.o("quote"); error = "Le prix vient de changer. Vérifiez-le, puis touchez encore une fois." }
                else { await model.refresh(); presentation.wrappedValue.dismiss() }
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// Plaque : fond blanc, bandes noires.
/// Ce que veut dire la distinction du chauffeur.
private struct DriverBadgeInfo: View {
    let driver: JSON
    @Environment(\.presentationMode) private var presentation
    var body: some View {
        let badge = driver.o("badge")
        ZStack(alignment: .topTrailing) {
            Theme.card.ignoresSafeArea()
            VStack(spacing: 8) {
                StarBadge(threshold: badge.i("threshold"), size: 120)
                Text(badge.s("name")).font(.system(size: 22, weight: .bold)).foregroundColor(.white)
                Text("\(driver.s("name", "Ce chauffeur")) a reçu plus de \(badge.i("threshold")) étoiles de ses passagers.").font(.system(size: 15.5)).foregroundColor(Theme.muted).multilineTextAlignment(.center)
            }.padding(.horizontal, 30).frame(maxWidth: .infinity, maxHeight: .infinity)
            CloseX { presentation.wrappedValue.dismiss() }.padding(18)
        }.preferredColorScheme(.dark)
    }
}

private struct PlateTag: View {
    let text: String
    var body: some View {
        HStack(spacing: 7) {
            Color.black.frame(width: 8)
            Text(text).font(.system(size: 15, weight: .heavy)).tracking(0.5).foregroundColor(.black).lineLimit(1).fixedSize()
            Color.black.frame(width: 8)
        }
        .frame(height: 27).background(Color.white).clipShape(RoundedRectangle(cornerRadius: 5))
        .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color.white, lineWidth: 1.5)).fixedSize()
        .accessibilityElement(children: .ignore).accessibilityLabel("Plaque \(text)")
    }
}

// MARK: - Bandeau « nouveau message »

private struct MessageAlert: View {
    let ride: JSON
    let message: JSON
    let onOpen: () -> Void
    let onClose: () -> Void
    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: 12) {
                Image(systemName: "message.fill").font(.system(size: 16)).foregroundColor(.black).frame(width: 38, height: 38).background(Circle().fill(WebTheme.accent))
                VStack(alignment: .leading, spacing: 2) {
                    Text(ride.o("driver").s("name", "Votre chauffeur")).font(.system(size: 14, weight: .bold)).foregroundColor(.white)
                    Text(preview).font(.system(size: 13.6)).foregroundColor(slate).lineLimit(2)
                }
                Spacer()
                CloseX(onClose)
            }
            .padding(14)
            .background(RoundedRectangle(cornerRadius: 16).fill(panelBg))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(WebTheme.cardLine, lineWidth: 1))
        }
        .buttonStyle(TapStyle())
        .transition(.move(edge: .top).combined(with: .opacity))
    }
    private var preview: String {
        switch message.s("type") {
        case "image": return "Photo"
        case "audio": return "Message vocal"
        case "location": return "Position partagée"
        default: return message.s("text")
        }
    }
}

// MARK: - Annulation (motifs du site)

private struct CancelSheet: View {
    @EnvironmentObject var model: RiderModel
    @Environment(\.presentationMode) private var presentation
    let ride: JSON
    @State private var policy: JSON?
    @State private var cancelling = false
    @State private var error = ""

    var body: some View {
        ZStack {
            panelBg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Annuler cette course ?").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                        Spacer(minLength: 8)
                        CloseX { presentation.wrappedValue.dismiss() }
                    }.padding(.bottom, 4)
                    if let p = policy {
                        if p.b("enabled") && p.d("fee") > 0 { Text("Des frais d’annulation de \(euro(p.d("fee"))) s’appliquent.").foregroundColor(.white) }
                        else if ride.s("status") == "arrived" { Text("Des frais d’annulation tardive peuvent s’appliquer : 3,00 € selon les conditions de la course.").foregroundColor(.white) }
                        else { Text("Aucuns frais pour cette annulation.").foregroundColor(slate) }
                    } else { ProgressView() }
                    ForEach(cancelReasons, id: \.self) { reason in
                        Button { cancel(reason) } label: {
                            Text(reason).font(.system(size: 13.6)).foregroundColor(.white).frame(maxWidth: .infinity, alignment: .leading).padding(14)
                                .background(RoundedRectangle(cornerRadius: 14).fill(Color.white.opacity(0.03)))
                                .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.white.opacity(0.06), lineWidth: 1))
                        }.buttonStyle(TapStyle()).disabled(cancelling || policy == nil)
                    }
                    ErrorText(message: error)
                    WebButton(title: "Annuler sans motif", danger: true, busy: cancelling) { cancel("") }.padding(.top, 4)
                    Button { presentation.wrappedValue.dismiss() } label: {
                        Text("Conserver ma course").font(.system(size: 15.2, weight: .semibold)).foregroundColor(.white).frame(maxWidth: .infinity).padding(12)
                    }.buttonStyle(TapStyle())
                }.font(.system(size: 13.6)).padding(20)
            }
        }
        .task { policy = (try? await NativeAPI.shared.call("GET", "/rides/\(ride.s("id"))/cancellation-policy")) ?? [:] }
    }

    private func cancel(_ reason: String) {
        guard let p = policy else { return }
        cancelling = true; error = ""
        var body: JSON = ["reason": reason]
        if p.b("enabled") { body["expectedCancellationCents"] = Int((p.d("fee") * 100).rounded()) }
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/cancel", body: body)
                model.ride = nil
                NativeSound.play("cancelled")
                presentation.wrappedValue.dismiss()
                await model.refresh()
            } catch { self.error = error.localizedDescription }
            cancelling = false
        }
    }
}

// MARK: - Fin de course : note et pourboire

/// Barre à faire défiler : 0 € au départ, un euro à la fois.
struct TipRoll: View {
    @Binding var value: Int
    let limit: Int
    private let step: CGFloat = 68
    /// Montant au centre, entre deux chiffres pendant que le doigt glisse.
    @State private var place: CGFloat = 0
    @State private var base: CGFloat?

    var body: some View {
        VStack(spacing: 12) {
            Text("Pourboire").font(.system(size: 13.5)).foregroundColor(Theme.muted)
            ZStack {
                Capsule().fill(Theme.card)
                Capsule().fill(Color.white).frame(width: 76, height: 46)
                ForEach(0...limit, id: \.self) { n in
                    let away = min(3, abs(n - value))
                    Text("\(n) €").font(.system(size: 16, weight: .bold)).monospacedDigit()
                        .foregroundColor(away == 0 ? .black : Color(sd: 0xC6C9D1)).opacity(away == 0 ? 1 : away == 1 ? 0.75 : 0.35)
                        .frame(width: step, height: 54).contentShape(Rectangle())
                        .offset(x: (CGFloat(n) - place) * step)
                        .onTapGesture { settle(n) }
                }
            }
            .frame(height: 54).clipShape(Capsule()).contentShape(Capsule())
            .gesture(DragGesture(minimumDistance: 4)
                .onChanged { g in
                    if base == nil { base = place }
                    place = bounded((base ?? 0) - g.translation.width / step)
                    pick(Int(place.rounded()))
                }
                .onEnded { g in
                    let end = bounded((base ?? 0) - g.predictedEndTranslation.width / step)
                    base = nil
                    settle(Int(end.rounded()))
                })
            .accessibilityElement(children: .ignore).accessibilityLabel("Pourboire").accessibilityValue("\(value) euros")
            .accessibilityAdjustableAction { way in settle(way == .increment ? value + 1 : value - 1) }
            Text("Faites glisser").font(.system(size: 12.5)).foregroundColor(Theme.muted)
        }
    }

    private func bounded(_ v: CGFloat) -> CGFloat { min(CGFloat(limit), max(0, v)) }
    private func pick(_ n: Int) {
        guard n != value else { return }
        value = n
        UISelectionFeedbackGenerator().selectionChanged()
    }
    private func settle(_ n: Int) {
        let end = min(limit, max(0, n))
        pick(end)
        withAnimation(.spring(response: 0.32, dampingFraction: 0.86)) { place = CGFloat(end) }
    }
}

/// Fin de course : note, puis pourboire si la carte n'est pas encore débitée. Sans aucun geste, la page se ferme seule ;
/// le débit ne dépend jamais d'elle, le serveur le fait. `remind` : rappel à l'ouverture suivante, sans pourboire.
struct RideEndView: View {
    let ride: JSON
    var remind = false
    let onDone: () -> Void
    @State private var rating = 0
    @State private var outside = false
    @State private var comment = ""
    @State private var tip = 0
    @State private var sending = false
    @State private var error = ""
    /// Phrase à lire avant de fermer (pourboire refusé par la banque, délai passé).
    @State private var notice = ""
    @State private var gestures = 0
    @State private var left = false

    private var name: String { ride.o("driver").s("name", "votre chauffeur") }
    private var open: Bool { !remind && ride.o("tip").b("open") }
    private var total: Double { ride.o("fare").d("total") + (open ? Double(tip) : 0) }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Spacer()
                Button { leave(["tip": 0, "closed": true]) } label: { Image(systemName: "xmark").font(.system(size: 19, weight: .semibold)).foregroundColor(Theme.muted).frame(width: 44, height: 44) }
                    .accessibilityLabel("Fermer")
            }
            ScrollView(showsIndicators: false) {
                VStack(spacing: 0) {
                    if !remind { EndCheckCard(ride: ride).padding(.bottom, 24) }
                    WebAvatar(name: name, url: ride.o("driver").s("avatar"), size: 76)
                    Text("Votre course avec \(name)").font(.system(size: 21, weight: .bold)).foregroundColor(.white).multilineTextAlignment(.center).padding(.top, 20).padding(.bottom, 22)
                    HStack(spacing: 9) {
                        ForEach(1...5, id: \.self) { n in
                            Button { rating = n } label: {
                                Image(systemName: n <= rating ? "star.fill" : "star").font(.system(size: 32)).foregroundColor(n <= rating ? .white : Color(sd: 0x55555C)).frame(width: 44, height: 44)
                            }.buttonStyle(TapStyle()).accessibilityLabel("\(n) étoile\(n > 1 ? "s" : "")")
                        }
                    }
                    if rating > 0 && rating < 5 {
                        VStack(spacing: 14) {
                            OutsideToggle(on: $outside)
                            TextField("Un commentaire (facultatif)", text: $comment).font(.system(size: 16)).foregroundColor(.white)
                                .padding(15).background(RoundedRectangle(cornerRadius: 16).fill(Theme.card))
                        }.padding(.top, 24)
                    }
                    if open { TipRoll(value: $tip, limit: max(1, ride.o("tip").i("max"))).padding(.top, 52) }
                }.padding(.top, 34).padding(.bottom, 24)
            }
            ErrorText(message: error)
            RPButton(title: remind ? "Envoyer la note" : "Valider · \(euro(total))", busy: sending, height: 56) { send() }
                .disabled(remind && rating == 0).opacity(remind && rating == 0 ? 0.45 : 1)
        }
        .padding(.horizontal, 24).padding(.vertical, 14)
        .background(Color.black.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .onChange(of: rating) { _ in touched() }
        .onChange(of: tip) { _ in touched() }
        .onChange(of: comment) { _ in touched() }
        .onChange(of: outside) { _ in touched() }
        // Deux minutes sans rien toucher : la page se ferme, la course est débitée seule.
        .task(id: gestures) {
            try? await Task.sleep(nanoseconds: 120_000_000_000)
            if !Task.isCancelled, !sending, notice.isEmpty { leave(["tip": 0]) }
        }
        .alert("Course débitée", isPresented: Binding(get: { !notice.isEmpty }, set: { if !$0 { notice = ""; onDone() } })) { Button("Compris") {} } message: { Text(notice) }
    }

    private func touched() {
        gestures += 1
        // Premier geste : le serveur laisse la page ouverte plus longtemps.
        if gestures == 1, open { Task { _ = try? await finish(["touch": true]) } }
    }
    private func finish(_ body: JSON) async throws -> JSON { try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/finish", body: body) }
    private func leave(_ body: JSON) {
        guard !left, !sending else { return }
        left = true
        // Même sans réponse, le serveur débite la course seule : la page n'attend pas.
        Task { _ = try? await finish(body) }
        onDone()
    }
    private func send() {
        guard !left, !sending else { return }
        sending = true; error = ""
        Task {
            do {
                var body: JSON = ["tip": open ? tip : 0, "closed": true]
                if rating > 0 { body["rating"] = rating; body["comment"] = String(comment.prefix(500)); body["outside"] = outside && rating < 5 }
                let done = try await finish(body)
                if done.b("refused") { notice = "Votre banque a refusé le pourboire. Seule la course est débitée." }
                else if done.b("late") { notice = "Le délai est passé : seule la course est débitée." }
                else { left = true; onDone() }
            } catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

/// À l'ouverture : un seul rappel pour noter la dernière course. Le serveur ne le redonne jamais.
struct RateBanner: View {
    let ride: JSON
    let onOpen: () -> Void
    let onClose: () -> Void
    var body: some View {
        HStack(spacing: 0) {
            Button(action: onOpen) {
                HStack(spacing: 13) {
                    Image(systemName: "star").font(.system(size: 17, weight: .semibold)).foregroundColor(.white).frame(width: 40, height: 40).background(Circle().fill(Color(sd: 0x242428)))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Notez votre course").font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                        Text("Avec \(ride.o("driver").s("name", "votre chauffeur")), en un geste.").font(.system(size: 13)).foregroundColor(Theme.muted)
                    }
                    Spacer(minLength: 0)
                }.contentShape(Rectangle())
            }.buttonStyle(TapStyle())
            Button(action: onClose) { Image(systemName: "xmark").font(.system(size: 14, weight: .semibold)).foregroundColor(Theme.muted).frame(width: 44, height: 44) }.accessibilityLabel("Fermer")
        }
        .padding(.leading, 14).padding(.vertical, 12).padding(.trailing, 4)
        .background(RoundedRectangle(cornerRadius: 22).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        .shadow(color: .black.opacity(0.6), radius: 20, y: 10).padding(.horizontal, 12).padding(.top, 8)
        .task { try? await Task.sleep(nanoseconds: 12_000_000_000); if !Task.isCancelled { onClose() } }
    }
}

// MARK: - Sécurité et signalement (passager)

struct RiderSafetyView: View {
    let ride: JSON
    @State private var report = false
    @State private var share = false

    var body: some View {
        Screen("Sécurité") {
            Text("En cas de danger immédiat, appelez les secours. StrasDrive ne contacte pas les secours à votre place et ne prévient pas le chauffeur.")
                .font(.system(size: 15)).foregroundColor(Theme.muted)
            call("Appeler les secours", "112 · gratuit, 24 h/24", "tel://112")
            call("Police ou gendarmerie", "17", "tel://17")
            Button { open("sms:114") } label: { Text("Écrire au 114 par SMS") }.buttonStyle(GoldButtonStyle(filled: false))
            Text("Le 114 répond par SMS si vous ne pouvez pas parler.").font(.system(size: 13)).foregroundColor(Theme.muted)
            Button { share = true } label: { Text("Partager mon trajet") }.buttonStyle(GoldButtonStyle(filled: false))
            Text("Vous choisissez à qui l’envoyer : adresses, chauffeur et plaque, sans votre code.").font(.system(size: 13)).foregroundColor(Theme.muted)
            Button { report = true } label: { Text("Signaler un problème") }.buttonStyle(GoldButtonStyle(filled: false, danger: true))
        }
        .sheet(isPresented: $share) { ShareSheet(items: [tripSummary(ride)]) }
        .background(Color.clear.sheet(isPresented: $report) { RiderReportView(ride: ride) })
    }

    private func open(_ link: String) { if let u = URL(string: link) { UIApplication.shared.open(u) } }

    private func call(_ title: String, _ sub: String, _ link: String) -> some View { EmergencyButton(title: title, sub: sub, link: link) }
}

struct EmergencyButton: View {
    let title: String
    let sub: String
    let link: String
    var body: some View {
        Button { if let u = URL(string: link) { UIApplication.shared.open(u) } } label: {
            HStack(spacing: 14) {
                Image(systemName: "phone.fill").font(.system(size: 20))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.system(size: 17, weight: .bold))
                    Text(sub).font(.system(size: 13.5)).opacity(0.85)
                }
                Spacer()
            }.foregroundColor(.white).padding(18).background(RoundedRectangle(cornerRadius: 18).fill(Color(sd: 0xC93A3A)))
        }.buttonStyle(TapStyle())
    }
}

/// Signalement pendant la course, ou litige après : envoyé à l'assistance sans quitter l'app (mêmes motifs que le site).
struct RiderReportView: View {
    let ride: JSON
    var dispute = false
    var first = ""
    @Environment(\.presentationMode) private var presentation
    @State private var reason = ""
    @State private var details = ""
    @State private var sending = false
    @State private var sent = false
    @State private var error = ""
    private var reasons: [(String, String)] { dispute ? Self.disputes : Self.reports }
    private static let disputes = [
        ("wrong_end", "Course terminée au mauvais endroit ou trop tôt"), ("driver_behavior", "Comportement du chauffeur"),
        ("wrong_driver", "Chauffeur ou véhicule différent de celui annoncé"), ("vehicle", "État du véhicule"),
        ("route", "Détour ou trajet anormal"), ("price", "Prix ou paiement incorrect"),
        ("not_done", "La course n’a pas eu lieu"), ("other", "Autre"),
    ]
    private static let reports = [
        ("dangerous_driving", "Conduite dangereuse, vitesse ou téléphone au volant"), ("intoxication", "Suspicion d’alcool ou de stupéfiants"),
        ("aggression", "Agressivité, insultes, menaces ou violence"), ("harassment", "Harcèlement, propos ou gestes sexuels inappropriés"),
        ("discrimination", "Discrimination ou propos haineux"), ("wrong_driver", "Chauffeur ou véhicule différent de celui annoncé"),
        ("unsafe_vehicle", "Véhicule dangereux, sale ou équipement de sécurité défectueux"), ("route_issue", "Détour injustifié ou refus de la destination"),
        ("payment_pressure", "Demande d’argent supplémentaire ou paiement imposé"), ("refusal", "Refus de prise en charge ou abandon du passager"),
        ("smoking", "Tabac, vapotage ou comportement gênant dans le véhicule"), ("privacy", "Atteinte à la vie privée, photo ou enregistrement non souhaité"),
        ("unwanted_contact", "Contact ou messages déplacés après la course"), ("other", "Autre"),
    ]
    private var note: String { details.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Screen(dispute ? "Ouvrir un litige" : "Signaler un problème") {
            if sent {
                Text(dispute ? "Votre litige est ouvert. L’assistant automatique vous répond dans Menu → Assistance, et un responsable reprend si une décision est nécessaire." : "Votre signalement a été envoyé à l’assistance StrasDrive.").font(.system(size: 16)).foregroundColor(.white)
                Button("Fermer") { presentation.wrappedValue.dismiss() }.buttonStyle(GoldButtonStyle())
            } else {
                Text(dispute ? "Que s’est-il passé ?" : "Choisissez ce qui correspond à la situation. En cas de danger, appelez le 112 : ce message ne prévient pas les secours.").font(.system(size: 14.5)).foregroundColor(Theme.muted)
                VStack(spacing: 0) {
                    ForEach(Array(reasons.enumerated()), id: \.offset) { i, item in
                        if i > 0 { Rectangle().fill(Theme.line).frame(height: 1) }
                        Button { reason = item.0; error = "" } label: {
                            HStack(spacing: 12) {
                                Image(systemName: reason == item.0 ? "largecircle.fill.circle" : "circle").font(.system(size: 19)).foregroundColor(reason == item.0 ? .white : Theme.muted)
                                Text(item.1).font(.system(size: 15, weight: reason == item.0 ? .semibold : .regular)).foregroundColor(.white).multilineTextAlignment(.leading)
                                Spacer(minLength: 0)
                            }.padding(.horizontal, 14).padding(.vertical, 12).frame(minHeight: 48).contentShape(Rectangle())
                        }.buttonStyle(TapStyle())
                    }
                }.background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
                Field(title: reason == "other" ? "Précisez (10 caractères minimum)" : "Précisions (facultatif)", text: $details)
                ErrorText(message: error)
                Button { send() } label: { if sending { ProgressView() } else { Text(dispute ? "Envoyer le litige" : "Envoyer le signalement") } }
                    .buttonStyle(GoldButtonStyle()).disabled(sending || reason.isEmpty || (reason == "other" && note.count < 10))
            }
        }
        .onAppear { if reason.isEmpty { reason = first } }
    }

    private func send() {
        sending = true; error = ""
        Task {
            do { _ = try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/\(dispute ? "dispute" : "report")", body: ["reason": reason, "details": String(note.prefix(2000))]); sent = true }
            catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

/// Distance entre la fin de la course et l'arrivée prévue (0 : rien à demander).
private func endAway(_ ride: JSON) -> Double { ride.o("fare").o("endCheck").d("meters") }

/// « Course terminée au bon endroit ? » : affiché seulement si la course a été terminée loin de l'arrivée prévue.
struct EndCheckCard: View {
    let ride: JSON
    @State private var normal = false
    @State private var dispute = false
    var onNormal: (() -> Void)? = nil

    var body: some View {
        if endAway(ride) > 0 && !normal {
            VStack(alignment: .leading, spacing: 10) {
                Text("Course terminée au bon endroit ?").font(.system(size: 17, weight: .bold)).foregroundColor(.white)
                Text("Elle a été terminée à \(kmLabel(endAway(ride))) de l’arrivée prévue.").font(.system(size: 14.5)).foregroundColor(Theme.muted)
                Button { normal = true; onNormal?() } label: { Text("Oui, c’est normal") }.buttonStyle(GoldButtonStyle(filled: false))
                Button { dispute = true } label: { Text("Non, ouvrir un litige") }.buttonStyle(GoldButtonStyle())
            }
            .padding(16).background(RoundedRectangle(cornerRadius: 18).fill(Theme.warning.opacity(0.1)))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.warning, lineWidth: 1))
            .sheet(isPresented: $dispute) { RiderReportView(ride: ride, dispute: true, first: "wrong_end") }
        }
    }
}

/// Historique : ouvrir un litige, ou voir où il en est.
struct RideDisputeSection: View {
    let ride: JSON
    @State private var state: JSON?
    @State private var loaded = false
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let state = state {
                Text(state.s("status") == "resolved" ? "Litige clos. Les réponses sont dans Menu → Assistance." : "Litige en cours. Les réponses sont dans Menu → Assistance.")
                    .font(.system(size: 14.5)).foregroundColor(Theme.muted)
            } else if loaded {
                EndCheckCard(ride: ride)
                Button { open = true } label: { Text("Ouvrir un litige") }.buttonStyle(GoldButtonStyle(filled: false))
            }
        }
        .onAppear { load() }
        .sheet(isPresented: $open, onDismiss: load) { RiderReportView(ride: ride, dispute: true) }
    }

    private func load() {
        Task {
            if let res = try? await NativeAPI.shared.call("GET", "/rides/\(ride.s("id"))/dispute") { state = res.has("dispute") ? res.o("dispute") : nil }
            loaded = true
        }
    }
}

/// Notification « Course terminée au bon endroit ? » touchée : la question s'ouvre par-dessus l'app.
struct EndCheckView: View {
    let rideId: String
    @Environment(\.presentationMode) private var presentation
    @State private var ride: JSON?
    @State private var error = ""

    var body: some View {
        Screen("Votre course") {
            if let ride = ride {
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        Row(title: "Départ", value: ride.o("pickup").s("address"))
                        ForEach(Array(ride.a("stops").enumerated()), id: \.offset) { _, stop in Row(title: "Arrêt", value: stop.s("address")) }
                        Row(title: "Arrivée prévue", value: ride.o("dropoff").s("address"))
                        Row(title: "Total", value: euro(ride.o("fare").d("total")))
                    }
                }
                EndCheckCard(ride: ride) { presentation.wrappedValue.dismiss() }
            } else if error.isEmpty { ProgressView().frame(maxWidth: .infinity) }
            ErrorText(message: error)
        }
        .onAppear { load() }
    }

    private func load() {
        Task {
            // App tout juste lancée : la session peut mettre un instant à être prête.
            for attempt in 0..<5 {
                do {
                    let res = try await NativeAPI.shared.call("GET", "/rides/\(rideId)")
                    ride = res.has("ride") ? res.o("ride") : res; return
                } catch { if attempt == 4 { self.error = error.localizedDescription } }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }
}

@MainActor
enum EndCheck {
    /// Attend que l'app soit affichée et la session prête (notification touchée app fermée), 10 secondes au plus.
    static func open(_ rideId: String) async {
        guard !rideId.isEmpty else { return }
        try? await Task.sleep(nanoseconds: 1_000_000_000)
        for _ in 0..<20 {
            let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
            if NativeAPI.shared.hasSession, var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController {
                while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
                top.present(UIHostingController(rootView: EndCheckView(rideId: rideId).preferredColorScheme(.dark)), animated: true)
                return
            }
            try? await Task.sleep(nanoseconds: 500_000_000)
        }
    }
}

/// Résumé à envoyer à un proche : adresses, chauffeur et plaque, jamais le code.
func tripSummary(_ ride: JSON) -> String {
    let d = ride.o("driver"), plate = d.o("vehicle").s("plate")
    return ["Mon trajet StrasDrive", "Référence : \(ride.s("id"))",
            "Départ : \(ride.o("pickup").s("address", "Non renseigné"))", "Destination : \(ride.o("dropoff").s("address", "Non renseignée"))",
            d.s("name").isEmpty ? "" : "Chauffeur : \(d.s("name"))", plate.isEmpty ? "" : "Immatriculation : \(plate)",
            "Résumé partagé à cet instant, sans suivi en direct."].filter { !$0.isEmpty }.joined(separator: "\n")
}

// MARK: - Voiture arrêtée pendant la course : « Tout va bien ? » (client et chauffeur)

@MainActor
enum StopCheck {
    private static var seen = Set<String>()
    private static weak var shown: UIViewController?
    private static var shownId = ""
    private static var waitingSince: Date?

    /// À chaque mise à jour de la course : pose la question une fois, la retire si la voiture est repartie.
    static func inspect(_ ride: JSON, me: String) {
        let check = ride.o("fare").o("stopCheck")
        let id = check.s("id")
        if id.isEmpty || check.b("answered") {
            waitingSince = nil
            if let old = shown, !old.isBeingDismissed, old.presentedViewController == nil { old.dismiss(animated: true) }
            return
        }
        guard shown == nil, !seen.contains(id) else { return }
        // Chauffeur : l'ouverture du GPS remplace tout l'écran et fermait la question aussitôt affichée.
        // On attend que la carte soit là (15 secondes au plus), puis la question se pose par-dessus.
        if me == "driver", NativeGuidance.shared.isOpening(ride.s("id")) {
            let since = waitingSince ?? Date()
            waitingSince = since
            if Date().timeIntervalSince(since) < 15 { return }
        }
        waitingSince = nil
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
        guard var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return }
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        seen.insert(id)
        shownId = id
        let host = UIHostingController(rootView: StopCheckView(ride: ride, me: me).preferredColorScheme(.dark))
        shown = host
        NativeSound.play("message")
        top.present(host, animated: true)
    }

    /// L'ouverture du GPS ferme la question sans réponse : elle sera reposée.
    static func interrupted() {
        guard let old = shown, !old.isBeingDismissed else { return }
        shown = nil
        seen.remove(shownId)
    }

    /// Notification touchée : la question revient, même si elle avait été fermée.
    static func reopen() { seen.removeAll() }
}

struct StopCheckView: View {
    let ride: JSON
    let me: String
    @Environment(\.presentationMode) private var presentation
    @State private var report = false
    @State private var share = false

    var body: some View {
        Screen("Tout va bien ?") {
            Text("La voiture est arrêtée depuis quelques minutes. \(me == "driver" ? "Le client" : "Le chauffeur") ne verra pas votre réponse.")
                .font(.system(size: 15)).foregroundColor(Theme.muted)
            Button { answer("ok"); presentation.wrappedValue.dismiss() } label: { Text("Tout va bien") }.buttonStyle(GoldButtonStyle())
            EmergencyButton(title: "Appeler les secours", sub: "112 · gratuit, 24 h/24", link: "tel://112")
            EmergencyButton(title: "Police ou gendarmerie", sub: "17", link: "tel://17")
            Button { if let u = URL(string: "sms:114") { UIApplication.shared.open(u) } } label: { Text("Écrire au 114 par SMS") }.buttonStyle(GoldButtonStyle(filled: false))
            Button { share = true } label: { Text("Partager mon trajet") }.buttonStyle(GoldButtonStyle(filled: false))
            Button { answer("help"); report = true } label: { Text("Signaler un problème") }.buttonStyle(GoldButtonStyle(filled: false, danger: true))
        }
        .sheet(isPresented: $share) { ShareSheet(items: [tripSummary(ride)]) }
        .background(Color.clear.sheet(isPresented: $report) {
            if me == "driver" { WebConversationView(thread: nil, onSent: { _ in }) } else { RiderReportView(ride: ride) }
        })
    }

    private func answer(_ value: String) {
        let path = "/rides/\(ride.s("id"))/stop-check", id = ride.o("fare").o("stopCheck").s("id")
        Task { _ = try? await NativeAPI.shared.call("POST", path, body: ["id": id, "answer": value]) }
    }
}
