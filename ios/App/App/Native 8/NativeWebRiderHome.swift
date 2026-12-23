import SwiftUI
import UIKit
import MapboxMaps

// Accueil passager identique au site (/dashboard) — miroir de RiderHome.kt (Android) :
// carte plein écran (chauffeurs proches, départ, arrivée, itinéraire doré), volet « Où allez-vous ? »,
// recherche du chauffeur, course en cours, annulation avec motifs, fin de course avec note.

// MARK: - Carte

enum RidePinKind { case pickup, dropoff, car }

struct RidePin {
    let kind: RidePinKind
    let coordinate: CLLocationCoordinate2D
}

struct WebRideMap: UIViewRepresentable {
    var pins: [RidePin]
    var route: [CLLocationCoordinate2D] = []
    var bottomPad: CGFloat = 280
    /// Faux pendant le choix du véhicule : seulement le départ et l'arrivée.
    var showsPerson = true
    @ObservedObject var location = NativeLocation.shared

    func makeUIView(context: Context) -> MapView {
        let center = NativeLocation.shared.last?.coordinate ?? CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521)
        let options = MapInitOptions(cameraOptions: CameraOptions(center: center, zoom: 14.5), styleURI: .dark)
        let map = MapView(frame: .zero, mapInitOptions: options)
        map.ornaments.options.scaleBar.visibility = .hidden
        map.ornaments.options.compass.visibility = .hidden
        map.ornaments.options.logo.position = .topLeft
        map.ornaments.options.attributionButton.position = .topRight
        let c = context.coordinator
        c.map = map
        c.lines = map.annotations.makePolylineAnnotationManager()
        c.lines?.lineCap = .round
        c.points = map.annotations.makePointAnnotationManager()
        c.zoomed = map.mapboxMap.onCameraChanged.observe { [weak c] _ in c?.keepApart() }
        return map
    }

    func updateUIView(_ map: MapView, context: Context) {
        let c = context.coordinator
        c.person = showsPerson ? location.last?.coordinate : nil
        let key = pins.map { "\($0.kind)\($0.coordinate.latitude),\($0.coordinate.longitude)" }.joined(separator: "|") + "|r\(route.count)"
        if key == c.key { c.keepApart(); return }
        let fixedKey = pins.filter { $0.kind != .car }.map { "\($0.coordinate.latitude),\($0.coordinate.longitude)" }.joined(separator: "|") + "|r\(route.count)"
        let refit = fixedKey != c.fixedKey
        c.key = key; c.fixedKey = fixedKey
        c.pins = pins.filter { $0.kind != .car }
        c.setRoute(route)
        c.move(to: pins.first { $0.kind == .car }?.coordinate)

        guard refit else { return }
        var coords = pins.filter { $0.kind != .car }.map { $0.coordinate } + route
        if coords.isEmpty { return }
        if coords.count == 1, let here = location.last?.coordinate, !pins.contains(where: { $0.kind == .dropoff }) { coords.append(here) }
        let lats = coords.map { $0.latitude }, lngs = coords.map { $0.longitude }
        let center = CLLocationCoordinate2D(latitude: (lats.min()! + lats.max()!) / 2, longitude: (lngs.min()! + lngs.max()!) / 2)
        let span = max(lngs.max()! - lngs.min()!, (lats.max()! - lats.min()!) * 1.6, 0.004)
        let zoom = max(3.0, min(16.0, log2(360.0 / (span * 2.0))))
        let target = CameraOptions(center: center, padding: UIEdgeInsets(top: route.isEmpty ? 40 : 110, left: 36, bottom: bottomPad, right: 36), zoom: CGFloat(zoom), bearing: 0, pitch: 0)
        _ = map.camera.ease(to: target, duration: 0.6, curve: .easeInOut, completion: nil)
    }

    static func dismantleUIView(_ uiView: MapView, coordinator: Coordinator) { coordinator.timer?.invalidate() }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator {
        weak var map: MapView?
        var points: PointAnnotationManager?
        var lines: PolylineAnnotationManager?
        var zoomed: Any?
        var key = ""
        var fixedKey = ""
        var pins: [RidePin] = []
        var person: CLLocationCoordinate2D?
        var timer: Timer?
        private var route: [CLLocationCoordinate2D] = []
        private var car: CLLocationCoordinate2D?
        private var opacity = 1.0
        private var drawn = ""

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
            drawn = ""
            keepApart()
        }

        /// Voiture trop près du bonhomme : il se décale sur le côté, relié à sa vraie place par un petit trait.
        func keepApart() {
            var side = ""
            if let map = map, let me = person, let car = car {
                let a = map.mapboxMap.point(for: me), b = map.mapboxMap.point(for: car)
                if abs(a.x - b.x) < 42, abs(a.y - b.y) < 42 { side = b.x > a.x ? "left" : "right" }
            }
            let now = "\(side)|\(person?.latitude ?? 0),\(person?.longitude ?? 0)"
            guard now != drawn else { return }
            drawn = now
            var marks: [PointAnnotation] = pins.map { pin in
                var a = PointAnnotation(id: "\(pin.kind)", coordinate: pin.coordinate)
                a.image = pin.kind == .pickup ? .init(image: WebRideMap.pickupImage, name: "sd-pickup") : .init(image: WebRideMap.dropoffImage, name: "sd-dropoff")
                return a
            }
            if let me = person {
                var a = PointAnnotation(id: "person", coordinate: me)
                a.image = side.isEmpty ? .init(image: WebRideMap.person, name: "sd-person")
                    : (side == "left" ? .init(image: WebRideMap.personLeft, name: "sd-person-left") : .init(image: WebRideMap.personRight, name: "sd-person-right"))
                marks.append(a)
            }
            if let car = car {
                var a = PointAnnotation(id: "car", coordinate: car)
                a.image = .init(image: WebRideMap.carImage, name: "sd-car")
                marks.append(a)
            }
            points?.annotations = marks
        }
    }

    /// Position du passager : bonhomme blanc, sans rond.
    static let person = MapMark.person(.white)
    static let personLeft = MapMark.aside(left: true)
    static let personRight = MapMark.aside(left: false)

    /// Départ : point vert cerclé de noir.
    static let pickupImage: UIImage = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 20)).image { _ in
        let o = UIBezierPath(ovalIn: CGRect(x: 3, y: 3, width: 14, height: 14))
        MapMark.green.setFill(); o.fill(); UIColor.black.setStroke(); o.lineWidth = 2.5; o.stroke()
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

/// Départ et arrivée, en haut de la carte pendant le choix du véhicule et la recherche.
private struct TripCard: View {
    let pickup: String
    let dropoff: String
    var onPickup: (() -> Void)? = nil
    var onDropoff: (() -> Void)? = nil
    var onClose: (() -> Void)? = nil
    var body: some View {
        HStack(spacing: 10) {
            VStack(spacing: 2) {
                line(Circle().fill(MapMarkColor.green), pickup, onPickup)
                line(RoundedRectangle(cornerRadius: 2).fill(MapMarkColor.red), dropoff, onDropoff)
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
    static let green = Color(sd: 0x3FBF87)
    static let red = Color(sd: 0xFF5C5C)
}

// MARK: - Accueil passager

final class BookingDraft: ObservableObject {
    @Published var pickup: Place?
    @Published var dropoff: Place?
    /// Départ rempli tout seul avec la position du client, et l'heure de la mesure. Un départ choisi à la main n'y touche pas.
    var here: Place?
    var hereAt = Date.distantPast
    var followsMe: Bool { pickup != nil && pickup?.lat == here?.lat && pickup?.lng == here?.lng }
    @Published var estimate: JSON?
    @Published var estimating = false
    @Published var vehicle = "economy"
    @Published var payment = "card"
    @Published var favoriteSelected = false
    /// Adresse en cours de modification : « pickup » ou « dropoff ».
    @Published var picking: String?
}

struct WebRiderHomeView: View {
    @EnvironmentObject var model: RiderModel
    @StateObject private var draft = BookingDraft()
    @State private var seen = false
    @State private var availability: JSON = [:]
    @State private var cancelOpen = false
    @State private var chatOpen = false

    var body: some View {
        ZStack(alignment: .bottom) {
            WebRideMap(pins: pins, route: route, bottomPad: model.ride == nil && draft.estimate != nil ? min(470, UIScreen.main.bounds.height * 0.55) : 280, showsPerson: model.ride.map { $0.s("status") != "in_progress" } ?? (draft.estimate == nil)).ignoresSafeArea()
            Group {
                if model.ride == nil && !model.loaded {
                    RiderPanel { ProgressView().frame(maxWidth: .infinity, minHeight: 120) }
                } else if let ride = model.ride {
                    if ride.s("status") == "searching" { SearchingPanel(ride: ride) { cancelOpen = true } }
                    else { ActivePanel(ride: ride, onCancel: { cancelOpen = true }, onChat: openChat) }
                } else {
                    BookingPanel(draft: draft, availability: availability)
                }
            }
            .padding(.horizontal, 12).padding(.bottom, 22)
            VStack {
                if let ride = model.ride {
                    TripCard(pickup: ride.o("pickup").s("address"), dropoff: ride.o("dropoff").s("address"))
                } else if model.loaded && draft.estimate != nil && !draft.estimating {
                    TripCard(pickup: draft.pickup?.address ?? "Départ", dropoff: draft.dropoff?.address ?? "Destination",
                             onPickup: { draft.picking = "pickup" }, onDropoff: { draft.picking = "dropoff" }) {
                        draft.dropoff = nil; draft.estimate = nil; draft.favoriteSelected = false
                    }
                } else if model.loaded && seen { NoDriverBadge(availability: availability).padding(.top, 6) }
                Spacer()
            }.padding(.horizontal, 12).padding(.top, 8)
            if let ride = model.ride, let msg = model.lastMessage, !chatOpen {
                VStack { MessageAlert(ride: ride, message: msg, onOpen: openChat) { model.lastMessage = nil }; Spacer() }.padding(12)
            }
        }
        .navigationBarHidden(true)
        .task(id: "\(model.ride == nil)|\(draft.pickup?.id ?? "")") {
            guard model.ride == nil, let p = draft.pickup else { availability = [:]; seen = false; return }
            while !Task.isCancelled {
                if let res = try? await NativeAPI.shared.call("GET", "/drivers/nearby?lat=\(p.lat)&lng=\(p.lng)") {
                    availability = res.o("availability"); seen = true
                }
                try? await Task.sleep(nanoseconds: 10_000_000_000)
            }
        }
        .sheet(isPresented: $chatOpen, onDismiss: { model.chatOpen = false }) {
            if let ride = model.ride { ChatView(rideId: ride.s("id"), me: "rider") }
        }
        .sheet(isPresented: $cancelOpen) {
            if let ride = model.ride { CancelSheet(ride: ride).environmentObject(model) }
        }
        .sheet(item: Binding(get: { model.completed.map { IdentifiedJSON(json: $0) } }, set: { if $0 == nil { model.completed = nil } })) { wrap in
            CompletedSheet(ride: wrap.json) { model.completed = nil }
        }
    }

    private func openChat() { chatOpen = true; model.chatOpen = true; model.unread = 0; model.lastMessage = nil }

    private var pins: [RidePin] {
        var out: [RidePin] = []
        if let ride = model.ride {
            let p = ride.o("pickup"), d = ride.o("dropoff"), l = ride.o("driver").o("location")
            if p.has("lat") { out.append(RidePin(kind: .pickup, coordinate: CLLocationCoordinate2D(latitude: p.d("lat"), longitude: p.d("lng")))) }
            if d.has("lat") { out.append(RidePin(kind: .dropoff, coordinate: CLLocationCoordinate2D(latitude: d.d("lat"), longitude: d.d("lng")))) }
            if l.has("lat") { out.append(RidePin(kind: .car, coordinate: CLLocationCoordinate2D(latitude: l.d("lat"), longitude: l.d("lng")))) }
        } else {
            if let p = draft.pickup { out.append(RidePin(kind: .pickup, coordinate: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lng))) }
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
    let availability: JSON
    @State private var payOpen = false
    @ObservedObject private var flow = RiderFlow.shared
    @State private var places: JSON = [:]
    @State private var planning = false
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
        let noDriver = !favoriteChosen && availability.has(draft.vehicle) && availability.o(draft.vehicle).i("count") == 0
        return Group {
            if let est = est, !draft.estimating {
                RiderPanel(inset: 12, maxHeight: max(190, min(410, UIScreen.main.bounds.height - 460))) {
                    if !favorite.s("id").isEmpty {
                        favoriteRow(favorite, chosen: favoriteChosen).padding(.bottom, 4)
                    }
                    ForEach(vehicles.filter { est.o("estimates").has($0.0) }, id: \.0) { item in vehicleRow(item, est, favoriteChosen: favoriteChosen) }
                    if let fare = fare { details(est.o("route"), fare).padding(.horizontal, 8).padding(.top, 8) }
                } footer: {
                    VStack(spacing: 10) {
                        payment
                        ErrorText(message: error)
                        bookButton(label: noDriver ? "Aucun chauffeur disponible" : (draft.payment == "card" ? "Payer et réserver" : "Commander et payer"),
                                   amount: noDriver ? nil : euro(fare?.d("total") ?? 0), enabled: !booking && !noDriver) { book(favoriteChosen: favoriteChosen, favorite: favorite) }
                        Button { AppPage.open("https://strasdrive.fr/terms") } label: {
                            Text("Prix TTC garanti · Conditions d’annulation applicables").font(.system(size: 11.5)).foregroundColor(slate).lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity)
                        }.buttonStyle(TapStyle())
                    }.padding(.horizontal, 12).padding(.bottom, 12)
                }
            } else {
                VoyagerPanel(places: places, busy: draft.estimating || (locating && draft.dropoff != nil), error: error,
                             onSearch: { setting = ""; planning = true }, onGo: go, onSet: { setting = $0; planning = true })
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
        .fullScreenCover(isPresented: $planning) { TripPage(draft: draft, places: $places, setting: setting) { estimate() } }
        .sheet(item: $cardForm) { f in PaySheet(form: f) { id in saveCard(id) } }
        .sheet(item: Binding(get: { draft.picking.map { PickTarget(id: $0) } }, set: { draft.picking = $0?.id })) { target in
            PlaceSearchView(title: target.id == "pickup" ? "Lieu de prise en charge" : "Quelle est votre destination ?") { place in
                if target.id == "pickup" { draft.pickup = place } else { draft.dropoff = place }
                draft.favoriteSelected = false
                draft.picking = nil
                estimate()
            }
        }
    }

    private struct PickTarget: Identifiable { let id: String }

    /// Un véhicule par ligne : icône, nom, temps d'arrivée, prix.
    private func vehicleRow(_ item: (String, String, String), _ est: JSON, favoriteChosen: Bool) -> some View {
        let type = item.0, fare = est.o("estimates").o(type), avail = availability.o(type)
        let on = !favoriteChosen && draft.vehicle == type
        let known = availability.has(type), free = avail.i("count") > 0
        let sub = !known ? item.2 : (free ? (avail.i("etaMinutes") > 0 ? "\(avail.i("etaMinutes")) min" : "Disponible") : "Aucun chauffeur disponible")
        return Button { withAnimation(.spring(response: 0.32, dampingFraction: 0.72)) { draft.favoriteSelected = false; draft.vehicle = type } } label: {
            HStack(spacing: 14) {
                Image(systemName: ["pet": "pawprint", "xl": "person.3", "comfort": "star"][type] ?? "car").font(.system(size: 19)).foregroundColor(.white).scaleEffect(CGFloat(on ? 1.25 : 1)).frame(width: 34)
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.1).font(.system(size: 16, weight: .bold)).foregroundColor(.white).scaleEffect(CGFloat(on ? 1.2 : 1), anchor: .leading)
                    Text(sub).font(.system(size: 13)).foregroundColor(slate).lineLimit(1)
                }
                Spacer(minLength: 6)
                VStack(alignment: .trailing, spacing: 1) {
                    Text(euro(fare.d("total"))).font(.system(size: 16, weight: .bold)).foregroundColor(.white).scaleEffect(CGFloat(on ? 1.2 : 1), anchor: .trailing)
                    if fare.d("discount") > 0 && fare.d("priceEndingDiscount") <= 0 { Text(euro(fare.d("originalTotal"))).font(.system(size: 12)).strikethrough().foregroundColor(slate) }
                }
            }
            .padding(.horizontal, 12).frame(minHeight: on ? 76 : 58)
            .background(RoundedRectangle(cornerRadius: 16).fill(on ? Color(sd: 0x242428) : Color.clear))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(on ? Color.white : Color.clear, lineWidth: 2).padding(1))
            .opacity(known && !free && !on ? 0.55 : 1)
            .contentShape(Rectangle())
        }.buttonStyle(TapStyle()).accessibilityLabel("\(item.1), \(sub), \(euro(fare.d("total")))\(on ? ", choisi" : "")")
    }

    /// Trajet et remise : tout ce qu'il faut savoir avant de payer, en petit.
    private func details(_ route: JSON, _ fare: JSON) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("\(kmLabel(route.d("distanceMeters"))) · \(route.b("approximate") ? "~" : "")\(durationShort(route.d("durationSeconds"))) de trajet · arrivée vers \(clockIn(route.d("durationSeconds")))\(route.b("approximate") ? " (approximatif)" : "")")
            if fare.d("discount") > 0 {
                Text("\(fare.d("priceEndingDiscount") > 0 ? "Ajustement du prix" : "Remise de \(Int((fare.d("discountRate") * 100).rounded())) %") : −\(euro(fare.d("discount")))").foregroundColor(.white)
            }
        }.font(.system(size: 12)).foregroundColor(slate).fixedSize(horizontal: false, vertical: true)
    }

    /// Paiement sur une ligne ; un appui montre carte et espèces.
    private var payment: some View {
        let cash = draft.payment == "cash", wallet = draft.payment == "wallet"
        let left = draft.estimate?.d("remaining") ?? 0
        return VStack(spacing: 8) {
            Button { withAnimation(.easeInOut(duration: 0.2)) { payOpen.toggle() } } label: {
                HStack(spacing: 10) {
                    Image(systemName: cash ? "banknote" : wallet ? "wallet.pass" : "creditcard").font(.system(size: 17)).foregroundColor(cash ? Theme.ok : wallet ? .white : Theme.cardBlue)
                    Text(cash ? "Espèces, au chauffeur" : wallet ? "Solde" : (card ?? "Ajouter une carte")).font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
                    Spacer()
                    Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(slate).rotationEffect(.degrees(payOpen ? 90 : 0))
                }
                .padding(.horizontal, 14).frame(minHeight: 46)
                .background(RoundedRectangle(cornerRadius: 14).fill(Color(sd: 0x141416))).contentShape(Rectangle())
            }.buttonStyle(TapStyle())
            if payOpen {
                HStack(spacing: 10) {
                    paymentOption("creditcard", "Carte bancaire", card ?? "Ajouter une carte", key: "card", detail: Theme.cardBlue)
                    paymentOption("banknote", "Espèces", "Règlement au chauffeur", key: "cash", detail: Theme.ok)
                }
                // Reste d'une ancienne recharge, proposé seulement s'il couvre la course.
                if left > 0, left >= (draft.estimate?.o("estimates").o(draft.vehicle).d("total") ?? .infinity) {
                    paymentOption("wallet.pass", "Solde", "Il vous reste \(euro(left))", key: "wallet", detail: .white)
                }
            }
        }
    }

    private func favoriteRow(_ favorite: JSON, chosen: Bool) -> some View {
        let free = favorite.s("status") == "available" && favorite.has("fare")
        return Button { draft.favoriteSelected.toggle() } label: {
            HStack(spacing: 11) {
                WebAvatar(name: favorite.s("name"), url: favorite.s("avatar"), size: 42)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 5) {
                        Text(favorite.s("name", "Votre chauffeur")).font(.system(size: 15, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        Image(systemName: "heart.fill").font(.system(size: 11)).foregroundColor(.white)
                    }
                    FavoriteState(state: favorite.s("status", "offline"), minutes: favorite.has("etaMinutes") ? favorite.i("etaMinutes") : nil)
                }
                Spacer()
                if favorite.has("fare") { Text(euro(favorite.o("fare").d("total"))).font(.system(size: 15, weight: .bold)).foregroundColor(.white) }
            }
            .padding(.horizontal, 12).padding(.vertical, 10)
            .background(RoundedRectangle(cornerRadius: 14).fill(chosen ? Color(sd: 0xFFFFFF, alpha: 0.10) : Color.white.opacity(0.03)))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(chosen ? accentIcon : Color.white.opacity(0.06), lineWidth: 1.5))
            .opacity(free ? 1 : 0.6)
        }.buttonStyle(TapStyle()).disabled(!free)
    }

    private func paymentOption(_ icon: String, _ title: String, _ detail: String, key: String, detail detailColor: Color) -> some View {
        let on = draft.payment == key
        return Button { draft.payment = key; withAnimation(.easeInOut(duration: 0.2)) { payOpen = false } } label: {
            VStack(spacing: 4) {
                HStack(spacing: 5) {
                    Image(systemName: icon).font(.system(size: 16)).foregroundColor(on ? accentIcon : .white)
                    Text(title).font(.system(size: 13.5, weight: .semibold)).foregroundColor(.white).lineLimit(1)
                }
                Text(detail).font(.system(size: 11.5)).foregroundColor(on ? detailColor : slate).lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 58)
            .background(RoundedRectangle(cornerRadius: 14).fill(on ? Color(sd: 0xFFFFFF, alpha: 0.10) : chipBg))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(on ? accentIcon : Color(sd: 0x2F2F33), lineWidth: on ? 1.5 : 1))
        }.buttonStyle(TapStyle())
    }

    private func bookButton(label: String, amount: String?, enabled: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if booking { ProgressView().progressViewStyle(CircularProgressViewStyle(tint: .black)) }
                else {
                    if draft.payment == "card" { Image(systemName: "creditcard").font(.system(size: 16)) }
                    Text(label).font(.system(size: 16, weight: .bold))
                    if let amount = amount {
                        Text(amount).font(.system(size: 16, weight: .heavy)).padding(.horizontal, 10).padding(.vertical, 2).background(Capsule().fill(Color.black.opacity(0.12)))
                    }
                }
            }
            .foregroundColor(.black).frame(maxWidth: .infinity, minHeight: 52)
            .background(Capsule().fill(Color.white))
            .opacity(enabled || booking ? 1 : 0.5)
        }.buttonStyle(TapStyle()).disabled(!enabled)
    }

    private func estimate() {
        guard let p = draft.pickup, let d = draft.dropoff else { draft.estimate = nil; return }
        draft.estimating = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/rides/estimate", body: ["pickup": ["lat": p.lat, "lng": p.lng], "dropoff": ["lat": d.lat, "lng": d.lng]])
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
        draft.dropoff = place; draft.favoriteSelected = false
        if draft.pickup != nil, !draft.followsMe || Date().timeIntervalSince(draft.hereAt) < 60 { estimate() } else { locate() }
    }

    /// Retour sur Voyager depuis un autre onglet : trajet à refaire, ou commande avec le chauffeur favori.
    private func arrive() {
        Task { await loadPlaces() }
        guard model.ride == nil else { flow.again = nil; flow.favorite = false; return }
        if let trip = flow.again {
            flow.again = nil
            draft.pickup = trip.pickup ?? draft.pickup; draft.dropoff = trip.dropoff
            estimate()
        } else if flow.favorite, draft.estimate == nil { setting = ""; planning = true }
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
            guard let here = await NativeLocation.shared.here() else { locating = false; if draft.dropoff != nil { setting = ""; planning = true }; return }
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
                    "pickup": p.payload, "dropoff": d.payload, "vehicleType": favoriteChosen ? favorite.s("vehicleType") : draft.vehicle,
                    "paymentMethod": draft.payment, "favorite": favoriteChosen, "deviceKey": InstallKey.value,
                ])
                if res.has("ride") { model.ride = res.o("ride") }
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

/// Voyager au repos : grand bouton blanc, quatre raccourcis et dernier trajet.
private struct VoyagerPanel: View {
    let places: JSON
    let busy: Bool
    let error: String
    let onSearch: () -> Void
    let onGo: (Place) -> Void
    let onSet: (String) -> Void
    static let station = Place(name: "Gare de Strasbourg", address: "Gare de Strasbourg", lat: 48.5851, lng: 7.7346)
    static let airport = Place(name: "Aéroport de Strasbourg · SXB", address: "Aéroport de Strasbourg · SXB", lat: 48.5385, lng: 7.6282)

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button(action: onSearch) {
                HStack(spacing: 11) {
                    Image(systemName: "magnifyingglass").font(.system(size: 18, weight: .bold))
                    Text("Où allez-vous ?").font(.system(size: 17, weight: .bold))
                }.foregroundColor(.black).frame(maxWidth: .infinity, minHeight: 58).background(Capsule().fill(Color.white))
            }.buttonStyle(TapStyle())
            HStack(spacing: 8) {
                saved("home", "Maison", "house")
                saved("work", "Travail", "briefcase")
                spot("Gare", "Centrale", "tram.fill") { onGo(Self.station) }
                spot("Aéroport", "Entzheim", "airplane") { onGo(Self.airport) }
            }
            if busy {
                HStack(spacing: 10) { ProgressView().tint(.white); Text("Calcul de votre trajet…").font(.system(size: 14)).foregroundColor(slate) }.frame(minHeight: 46)
            } else if let last = RiderFlow.place(places.o("last")) {
                Button { onGo(last) } label: {
                    HStack(spacing: 12) {
                        RPIcon(icon: "clock.arrow.circlepath")
                        RPText(title: shortAddress(last.address), detail: "Dernier trajet")
                        if places.o("last").d("total") > 0 { Text(euro(places.o("last").d("total"))).font(.system(size: 13)).foregroundColor(slate) }
                    }.contentShape(Rectangle())
                }.buttonStyle(TapStyle())
            }
            ErrorText(message: error)
        }
        .padding(16).background(panelBg).clipShape(RoundedRectangle(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }

    private func saved(_ key: String, _ name: String, _ icon: String) -> some View {
        let place = RiderFlow.place(places.o(key))
        return spot(name, place.map { shortAddress($0.address) } ?? "Ajouter", icon) { if let place = place { onGo(place) } else { onSet(key) } }
    }

    private func spot(_ name: String, _ detail: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 2) {
                Image(systemName: icon).font(.system(size: 17)).foregroundColor(.white).frame(height: 21).padding(.bottom, 6)
                Text(name).font(.system(size: 14, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.75)
                Text(detail).font(.system(size: 12)).foregroundColor(slate).lineLimit(1)
            }
            .padding(.horizontal, 10).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading)
            .background(LinearGradient(colors: [Color(sd: 0x1F1F23), Color(sd: 0x141416)], startPoint: .topLeading, endPoint: .bottomTrailing))
            .clipShape(RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        }.buttonStyle(TapStyle()).disabled(busy)
    }
}

/// Affiché seulement quand personne ne peut venir : le passager ne voit rien des chauffeurs.
private struct NoDriverBadge: View {
    let availability: JSON
    private var none: Bool { !availability.isEmpty && !availability.keys.contains { availability.o($0).i("count") > 0 } }
    var body: some View {
        if none {
            HStack(spacing: 8) {
                Circle().fill(slate).frame(width: 8, height: 8)
                Text("Aucun chauffeur disponible pour le moment").font(.system(size: 13.5, weight: .semibold)).foregroundColor(.white)
            }
            .padding(.horizontal, 15).padding(.vertical, 9).background(Capsule().fill(Color.black.opacity(0.85))).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        }
    }
}

/// Page pleine : départ, arrivée, adresses enregistrées, récentes, ou un point sur la carte.
private struct TripPage: View {
    @ObservedObject var draft: BookingDraft
    @Binding var places: JSON
    let setting: String
    let onReady: () -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var saving: PlaceKey?
    @State private var picking = false
    @State private var error = ""
    @State private var opened = false
    private struct PlaceKey: Identifiable { let id: String }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            VStack(spacing: 0) {
                HStack(spacing: 12) {
                    RPRound(icon: "arrow.left", label: "Retour") { presentation.wrappedValue.dismiss() }
                    Text("Votre trajet").font(.system(size: 24, weight: .bold)).foregroundColor(.white)
                    Spacer()
                    Button { later() } label: {
                        Label("Plus tard", systemImage: "clock").font(.system(size: 14, weight: .bold)).foregroundColor(.white).padding(.horizontal, 14).frame(minHeight: 42)
                            .background(Capsule().fill(Theme.raised)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
                    }.buttonStyle(TapStyle())
                }.padding(.horizontal, 16).padding(.vertical, 10)
                ScrollView { list.padding(.horizontal, 16).padding(.bottom, 24) }
            }
        }
        .preferredColorScheme(.dark)
        .onChange(of: "\(draft.pickup?.id ?? "")|\(draft.dropoff?.id ?? "")") { _ in finish() }
        .onAppear { if !opened { opened = true; if !setting.isEmpty { saving = PlaceKey(id: setting) } } }
        .task { if draft.pickup == nil, let here = await riderHere(), draft.pickup == nil { draft.here = here; draft.hereAt = Date(); draft.pickup = here } }
        .sheet(item: $saving) { key in
            PlaceSearchView(title: key.id == "home" ? "Adresse de la maison" : "Adresse du travail") { place in save(key.id, place) }
        }
        .sheet(isPresented: $picking) { MapPickSheet { place in draft.dropoff = place } }
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 12) {
            RPRoute(pickup: $draft.pickup, dropoff: $draft.dropoff) { error = $0 }
            ErrorText(message: error)
            RPBox {
                savedRow("home", "Maison", "house")
                RPLine()
                savedRow("work", "Travail", "briefcase")
            }
            if !places.a("recent").isEmpty {
                RPTitle(text: "Récents")
                RPBox {
                    ForEach(Array(places.a("recent").enumerated()), id: \.offset) { i, item in
                        if i > 0 { RPLine() }
                        RPLink(icon: "clock.arrow.circlepath", title: shortAddress(item.s("address")), detail: item.s("address").split(separator: ",").dropFirst().joined(separator: ",").trimmingCharacters(in: .whitespaces)) { draft.dropoff = RiderFlow.place(item) }
                    }
                }
            }
            RPButton(title: "Choisir sur la carte", icon: "mappin.and.ellipse", white: false) { picking = true }
        }
    }

    private func savedRow(_ key: String, _ name: String, _ icon: String) -> some View {
        let place = RiderFlow.place(places.o(key))
        return HStack(spacing: 8) {
            Button { if let place = place { draft.dropoff = place } else { saving = PlaceKey(id: key) } } label: {
                HStack(spacing: 12) { RPIcon(icon: icon); RPText(title: name, detail: place?.address ?? "") }.contentShape(Rectangle())
            }.buttonStyle(TapStyle())
            RPSmall(title: place == nil ? "Ajouter" : "Changer") { saving = PlaceKey(id: key) }
        }.padding(.vertical, 9)
    }

    private func save(_ key: String, _ place: Place) {
        error = ""
        Task {
            do {
                places = try await NativeAPI.shared.call("POST", "/riders/me/places", body: ["key": key, "place": place.payload])
                draft.dropoff = place
            } catch { self.error = error.localizedDescription }
        }
    }

    private func finish() {
        guard draft.pickup != nil, draft.dropoff != nil else { return }
        presentation.wrappedValue.dismiss()
        onReady()
    }

    private func later() {
        let trip = RiderFlow.Trip(pickup: draft.pickup, dropoff: draft.dropoff)
        presentation.wrappedValue.dismiss()
        RiderFlow.shared.book(trip)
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
                actions(status)
                if opened { drawer(status, live, hasLive: hasLive) }
            }
        } footer: { EmptyView() }
        .background(Color.clear.sheet(isPresented: $badgeOpen) { DriverBadgeInfo(driver: ride.o("driver")) })
        .background(Color.clear.sheet(isPresented: $safety) { RiderSafetyView(ride: ride) })
        .background(Color.clear.sheet(isPresented: $report) { RiderReportView(ride: ride) })
    }

    private func title(_ status: String) -> String {
        ["queued": "Chauffeur réservé", "accepted": "En route", "arrived": "Votre chauffeur est là", "in_progress": "Vers la destination"][status] ?? ""
    }
    private func minutes(_ status: String, _ live: JSON, hasLive: Bool) -> String {
        if status == "queued" {
            let wait = ride.o("chaining").d("estimatedPickupWaitSeconds")
            return wait > 0 ? "\(max(1, Int((wait / 60).rounded()))) min" : ""
        }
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
            if hasLive { line("clock", status == "in_progress" ? "Arrivée à destination" : "Chauffeur là", "vers \(clockIn(live.d("durationSeconds")))\(live.b("approximate") ? " environ" : "")") }
            if status == "accepted" || status == "arrived" { Button { safety = true } label: { line("checkmark.shield", "Sécurité") }.buttonStyle(TapStyle()) }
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

// MARK: - Fin de course : reçu + note

private struct CompletedSheet: View {
    let ride: JSON
    let onDone: () -> Void
    @State private var rating = 0
    @State private var outside = false
    @State private var comment = ""
    @State private var sending = false
    @State private var error = ""

    var body: some View {
        let fare = ride.o("fare")
        return ZStack {
            panelBg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HStack {
                        Text("Course terminée").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                        Spacer(minLength: 8)
                        CloseX(onDone)
                    }
                    EndCheckCard(ride: ride)
                    VStack(spacing: 4) {
                        line("Prise en charge + distance + durée", fare.d("baseFare") + fare.d("distanceFare") + fare.d("timeFare"))
                        if fare.d("minimumFareSupplement") > 0 { line("Application du prix minimum", fare.d("minimumFareSupplement")) }
                        if fare.d("supplement") > 0 { line("Supplément", fare.d("supplement")) }
                        line("Frais de réservation", fare.d("bookingFee"))
                        if fare.o("pickupWaiting").d("amount") > 0 { line("Attente à la prise en charge", fare.o("pickupWaiting").d("amount")) }
                        if fare.d("discount") > 0 { line(fare.d("priceEndingDiscount") > 0 ? "Ajustement du prix" : "Remise (\(Int((fare.d("discountRate") * 100).rounded())) %)", -fare.d("discount")) }
                        Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1).padding(.top, 6)
                        HStack {
                            Text("Total (\(paymentLabel(ride.o("payment").s("method"))))").fontWeight(.bold)
                            Spacer()
                            Text(euro(fare.d("total"))).fontWeight(.bold)
                        }.font(.system(size: 15)).foregroundColor(.white).padding(.top, 4)
                    }
                    .padding(20).background(RoundedRectangle(cornerRadius: 20).fill(Color.white.opacity(0.04)))
                    VStack(spacing: 10) {
                        let name = ride.o("driver").s("name")
                        Text("Comment s’est passée votre course\(name.isEmpty ? "" : " avec \(name)") ?").font(.system(size: 13.6)).foregroundColor(slate).multilineTextAlignment(.center)
                        HStack(spacing: 6) {
                            ForEach(1...5, id: \.self) { n in
                                Button { rating = n } label: {
                                    Image(systemName: n <= rating ? "star.fill" : "star").font(.system(size: 30))
                                        .foregroundColor(n <= rating ? WebTheme.accent : Color.white.opacity(0.25))
                                        .scaleEffect(CGFloat(n <= rating ? 1.05 : 1)).animation(.spring(response: 0.25), value: rating)
                                }.buttonStyle(TapStyle())
                            }
                        }
                        if rating > 0 {
                            if rating < 5 { OutsideToggle(on: $outside) }
                            TextField("Laisser un commentaire (facultatif)", text: $comment)
                                .foregroundColor(.white).padding(14).frame(minHeight: 72, alignment: .top)
                                .background(RoundedRectangle(cornerRadius: 12).fill(inputBg))
                                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.12), lineWidth: 1))
                        }
                    }.frame(maxWidth: .infinity)
                    ErrorText(message: error)
                    WebButton(title: rating > 0 ? "Envoyer la note" : "Terminé", primary: true, busy: sending) { send() }
                }.padding(20)
            }
        }
    }

    private func line(_ label: String, _ amount: Double) -> some View {
        HStack {
            Text(label).foregroundColor(slate)
            Spacer()
            Text(amount < 0 ? "−\(euro(-amount))" : euro(amount)).foregroundColor(.white)
        }.font(.system(size: 13.6))
    }

    private func send() {
        if rating == 0 { onDone(); return }
        sending = true; error = ""
        Task {
            do { _ = try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/rate", body: ["rating": rating, "comment": String(comment.prefix(500)), "outside": outside && rating < 5]); onDone() }
            catch { self.error = error.localizedDescription }
            sending = false
        }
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

    /// À chaque mise à jour de la course : pose la question une fois, la retire si la voiture est repartie.
    static func inspect(_ ride: JSON, me: String) {
        let check = ride.o("fare").o("stopCheck")
        let id = check.s("id")
        if id.isEmpty || check.b("answered") {
            if let old = shown, !old.isBeingDismissed, old.presentedViewController == nil { old.dismiss(animated: true) }
            return
        }
        guard shown == nil, !seen.contains(id) else { return }
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
        guard var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return }
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        seen.insert(id)
        let host = UIHostingController(rootView: StopCheckView(ride: ride, me: me).preferredColorScheme(.dark))
        shown = host
        NativeSound.play("message")
        top.present(host, animated: true)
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
            if me == "driver" { WebConversationView(thread: nil) { _ in report = false } } else { RiderReportView(ride: ride) }
        })
    }

    private func answer(_ value: String) {
        let path = "/rides/\(ride.s("id"))/stop-check", id = ride.o("fare").o("stopCheck").s("id")
        Task { _ = try? await NativeAPI.shared.call("POST", path, body: ["id": id, "answer": value]) }
    }
}
