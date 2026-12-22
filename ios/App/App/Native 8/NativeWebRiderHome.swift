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
        map.location.options.puckType = showsPerson ? .puck2D(Puck2DConfiguration(topImage: Self.personImage(), scale: .constant(1.0))) : nil
        context.coordinator.showsPerson = showsPerson
        context.coordinator.lines = map.annotations.makePolylineAnnotationManager()
        context.coordinator.points = map.annotations.makePointAnnotationManager()
        return map
    }

    func updateUIView(_ map: MapView, context: Context) {
        let c = context.coordinator
        if c.showsPerson != showsPerson {
            c.showsPerson = showsPerson
            map.location.options.puckType = showsPerson ? .puck2D(Puck2DConfiguration(topImage: Self.personImage(), scale: .constant(1.0))) : nil
        }
        let key = pins.map { "\($0.kind)\($0.coordinate.latitude),\($0.coordinate.longitude)" }.joined(separator: "|") + "|r\(route.count)"
        if key == c.key { return }
        let fixedKey = pins.filter { $0.kind != .car }.map { "\($0.coordinate.latitude),\($0.coordinate.longitude)" }.joined(separator: "|") + "|r\(route.count)"
        let refit = fixedKey != c.fixedKey
        c.key = key; c.fixedKey = fixedKey

        // Itinéraire blanc.
        if route.count >= 2 {
            var line = PolylineAnnotation(lineCoordinates: route)
            line.lineColor = StyleColor(UIColor.white)
            line.lineWidth = 4
            c.lines?.annotations = [line]
        } else { c.lines?.annotations = [] }

        c.points?.annotations = pins.map { pin in
            var a = PointAnnotation(coordinate: pin.coordinate)
            switch pin.kind {
            case .pickup: a.image = .init(image: Self.pickupImage, name: "sd-pickup")
            case .dropoff: a.image = .init(image: Self.dropoffImage, name: "sd-dropoff")
            case .car: a.image = .init(image: Self.carImage, name: "sd-car")
            }
            return a
        }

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

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator {
        var points: PointAnnotationManager?
        var lines: PolylineAnnotationManager?
        var key = ""
        var fixedKey = ""
        var showsPerson = true
    }

    /// Position du passager : bonhomme blanc, sans rond.
    static func personImage() -> UIImage { MapMark.person(.white) }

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
private func routeQuality(_ r: JSON) -> String {
    if r.b("approximate") { return "Itinéraire approximatif" }
    return r.s("source") == "mapbox" || r.s("source") == "google" ? "Trafic en temps réel" : "Itinéraire calculé"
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
    @State private var nearby: [JSON] = []
    @State private var availability: JSON = [:]
    @State private var cancelOpen = false
    @State private var chatOpen = false

    var body: some View {
        ZStack(alignment: .bottom) {
            WebRideMap(pins: pins, route: route, bottomPad: model.ride == nil && draft.estimate != nil ? min(470, UIScreen.main.bounds.height * 0.55) : 280, showsPerson: model.ride != nil || draft.estimate == nil).ignoresSafeArea()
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
                    if ride.s("status") == "searching" { TripCard(pickup: ride.o("pickup").s("address"), dropoff: ride.o("dropoff").s("address")) }
                } else if model.loaded && draft.estimate != nil && !draft.estimating {
                    TripCard(pickup: draft.pickup?.address ?? "Départ", dropoff: draft.dropoff?.address ?? "Destination",
                             onPickup: { draft.picking = "pickup" }, onDropoff: { draft.picking = "dropoff" }) {
                        draft.dropoff = nil; draft.estimate = nil; draft.favoriteSelected = false
                    }
                }
                Spacer()
            }.padding(.horizontal, 12).padding(.top, 8)
            if let ride = model.ride, let msg = model.lastMessage, !chatOpen {
                VStack { MessageAlert(ride: ride, message: msg, onOpen: openChat) { model.lastMessage = nil }; Spacer() }.padding(12)
            }
        }
        .navigationBarHidden(true)
        .task(id: "\(model.ride == nil)|\(draft.pickup?.id ?? "")") {
            guard model.ride == nil, let p = draft.pickup else { nearby = []; availability = [:]; return }
            while !Task.isCancelled {
                if let res = try? await NativeAPI.shared.call("GET", "/drivers/nearby?lat=\(p.lat)&lng=\(p.lng)") {
                    nearby = res.a("drivers"); availability = res.o("availability")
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
            // Choix du véhicule : seulement le départ et l'arrivée.
            for n in nearby where draft.estimate == nil && n.o("location").has("lat") {
                out.append(RidePin(kind: .car, coordinate: CLLocationCoordinate2D(latitude: n.o("location").d("lat"), longitude: n.o("location").d("lng"))))
            }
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
    @State private var locating = false
    @State private var booking = false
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
                    if favorite.s("status") == "available" && favorite.has("fare") {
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
                        Button { if let u = URL(string: "https://strasdrive.fr/terms") { UIApplication.shared.open(u) } } label: {
                            Text("Prix TTC garanti · Conditions d’annulation applicables").font(.system(size: 11.5)).foregroundColor(slate).lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity)
                        }.buttonStyle(TapStyle())
                    }.padding(.horizontal, 12).padding(.bottom, 12)
                }
            } else {
                RiderPanel {
                    Text("Où allez-vous ?").font(.system(size: 20, weight: .bold)).foregroundColor(.white).padding(.bottom, 14)
                    HStack(spacing: 8) {
                        addressInput("circle", draft.pickup?.address ?? "", "Lieu de prise en charge") { draft.picking = "pickup" }
                        Button { locate() } label: {
                            Group {
                                if locating { ProgressView().progressViewStyle(CircularProgressViewStyle(tint: WebTheme.accent)) }
                                else { Image(systemName: "scope").font(.system(size: 17)).foregroundColor(WebTheme.accent) }
                            }
                            .frame(width: 48, height: 48)
                            .background(RoundedRectangle(cornerRadius: 14).fill(Color(sd: 0xFFFFFF, alpha: 0.10)))
                            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color(sd: 0xFFFFFF, alpha: 0.35), lineWidth: 1))
                        }.buttonStyle(TapStyle()).disabled(locating)
                    }
                    addressInput("mappin.and.ellipse", draft.dropoff?.address ?? "", "Quelle est votre destination ?") { draft.picking = "dropoff" }.padding(.top, 12)
                    if draft.estimating {
                        HStack(spacing: 8) { ProgressView(); Text("Calcul des tarifs…").font(.system(size: 13.6)).foregroundColor(slate) }.padding(.top, 16)
                    }
                    ErrorText(message: error)
                }
            }
        }
        .onAppear { if draft.pickup == nil { locate() } }
        .task { await loadCard() }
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
                Image(systemName: ["pet": "pawprint", "xl": "person.3", "comfort": "star"][type] ?? "car").font(.system(size: 19)).foregroundColor(.white).scaleEffect(on ? 1.25 : 1).frame(width: 34)
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.1).font(.system(size: 16, weight: .bold)).foregroundColor(.white).scaleEffect(on ? 1.2 : 1, anchor: .leading)
                    Text(sub).font(.system(size: 13)).foregroundColor(slate).lineLimit(1)
                }
                Spacer(minLength: 6)
                VStack(alignment: .trailing, spacing: 1) {
                    Text(euro(fare.d("total"))).font(.system(size: 16, weight: .bold)).foregroundColor(.white).scaleEffect(on ? 1.2 : 1, anchor: .trailing)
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
        let cash = draft.payment == "cash"
        return VStack(spacing: 8) {
            Button { withAnimation(.easeInOut(duration: 0.2)) { payOpen.toggle() } } label: {
                HStack(spacing: 10) {
                    Image(systemName: cash ? "banknote" : "creditcard").font(.system(size: 17)).foregroundColor(cash ? Theme.ok : Theme.cardBlue)
                    Text(cash ? "Espèces, au chauffeur" : (card ?? "Ajouter une carte")).font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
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
            }
        }
    }

    private func addressInput(_ icon: String, _ value: String, _ placeholder: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon).font(.system(size: 15)).foregroundColor(accentIcon)
                Text(value.isEmpty ? placeholder : value).font(.system(size: 16)).foregroundColor(value.isEmpty ? slate : .white).lineLimit(1)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14).frame(height: 48)
            .background(RoundedRectangle(cornerRadius: 12).fill(inputBg))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.12), lineWidth: 1))
        }.buttonStyle(TapStyle())
    }

    private func favoriteRow(_ favorite: JSON, chosen: Bool) -> some View {
        Button { draft.favoriteSelected.toggle() } label: {
            HStack(spacing: 10) {
                Image(systemName: "heart").font(.system(size: 20)).foregroundColor(accentIcon)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Mon chauffeur favori").font(.system(size: 13.6, weight: .bold)).foregroundColor(.white)
                    Text(favorite.o("driver").s("name", "Votre chauffeur")).font(.system(size: 12)).foregroundColor(slate)
                }
                Spacer()
                Text(euro(favorite.o("fare").d("total"))).font(.system(size: 13.6, weight: .bold)).foregroundColor(.white)
            }
            .padding(.horizontal, 12).padding(.vertical, 10)
            .background(RoundedRectangle(cornerRadius: 14).fill(chosen ? Color(sd: 0xFFFFFF, alpha: 0.10) : Color.white.opacity(0.03)))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(chosen ? accentIcon : Color.white.opacity(0.06), lineWidth: 1.5))
        }.buttonStyle(TapStyle())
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
                    if res.o("favorite").s("status") != "available" { draft.favoriteSelected = false }
                    if !res.o("estimates").has(draft.vehicle), let first = vehicles.first(where: { res.o("estimates").has($0.0) }) { draft.vehicle = first.0 }
                } else { draft.estimate = nil; error = res.s("error", "Impossible d’estimer le tarif — réessayez dans un instant") }
            } catch { draft.estimate = nil; self.error = error.localizedDescription }
            draft.estimating = false
        }
    }

    private func locate() {
        locating = true
        NativeLocation.shared.start(background: false)
        Task {
            var waited = 0
            while NativeLocation.shared.last == nil && waited < 10 { try? await Task.sleep(nanoseconds: 1_000_000_000); waited += 1 }
            guard let here = NativeLocation.shared.last else { locating = false; error = "Impossible d’obtenir votre position — autorisez la localisation"; return }
            var address = "Position actuelle"
            if let res = try? await NativeAPI.shared.call("GET", "/geo/search?reverse=1&lat=\(here.coordinate.latitude)&lng=\(here.coordinate.longitude)"), let first = res.a("results").first {
                address = first.s("address", address)
            }
            draft.pickup = Place(name: address, address: address, lat: here.coordinate.latitude, lng: here.coordinate.longitude)
            locating = false
            estimate()
        }
    }

    private func book(favoriteChosen: Bool, favorite: JSON) {
        guard let p = draft.pickup, let d = draft.dropoff else { return }
        booking = true; error = ""
        Task {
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
    let ride: JSON
    let onCancel: () -> Void
    let onChat: () -> Void
    @State private var copied = false

    var body: some View {
        let status = ride.s("status")
        let driver = ride.o("driver")
        let live = ride.o("liveRoute")
        let toDestination = status == "in_progress"
        let hasLive = (status == "accepted" || status == "in_progress") && live.has("durationSeconds")
        let minutes = max(1, Int((live.d("durationSeconds") / 60).rounded()))
        let approx = live.b("approximate") ? "~" : ""
        return RiderPanel {
            if ride.has("driver") {
                HStack(spacing: 12) {
                    WebAvatar(name: driver.s("name"), url: driver.s("avatar"))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(driver.s("name", "Chauffeur")).font(.system(size: 16, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        HStack(spacing: 8) {
                            Text("★ \(String(format: "%.2f", driver.d("rating", 5)).replacingOccurrences(of: ".", with: ","))\(driver.i("ratingCount") == 0 ? " · Nouveau" : "")").font(.system(size: 12, weight: .semibold)).foregroundColor(WebTheme.accent)
                            Text("\(driver.i("totalTrips")) courses").font(.system(size: 12)).foregroundColor(slate)
                        }
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 4) {
                        let v = driver.o("vehicle")
                        Text([v.s("color"), v.s("make"), v.s("model")].filter { !$0.isEmpty }.joined(separator: " ")).font(.system(size: 13.6, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        if !v.s("plate").isEmpty {
                            Text(v.s("plate")).font(.system(size: 12, weight: .semibold, design: .monospaced)).foregroundColor(.white)
                                .padding(.horizontal, 10).padding(.vertical, 3).background(Capsule().fill(Color.white.opacity(0.08)))
                        }
                    }
                }
                .padding(14).background(RoundedRectangle(cornerRadius: 16).fill(Color(sd: 0x141416))).padding(.bottom, 12)
            }
            HStack(spacing: 8) {
                small("checkmark.shield", "Sécurité") { open("https://strasdrive.fr/contact?topic=safety&ride=\(ride.s("id"))") }
                small("flag", "Signaler") { open("https://strasdrive.fr/contact?topic=ride_issue&ride=\(ride.s("id"))") }
            }
            if status != "in_progress" {
                HStack {
                    Text("Votre course").font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                    Spacer()
                    Button(action: onCancel) {
                        HStack(spacing: 6) { Image(systemName: "xmark"); Text("Annuler la course").font(.system(size: 13.6, weight: .semibold)) }
                            .foregroundColor(Color(sd: 0xFF5C5C)).padding(.horizontal, 12).frame(minHeight: 44)
                            .background(RoundedRectangle(cornerRadius: 12).fill(Color(sd: 0x242428)))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(sd: 0xFF5C5C, alpha: 0.4), lineWidth: 1))
                    }.buttonStyle(TapStyle())
                }.padding(.top, 8).padding(.bottom, 14)
            }
            if status == "queued" {
                let wait = ride.o("chaining").d("estimatedPickupWaitSeconds")
                VStack(alignment: .leading, spacing: 2) {
                    Text("Votre chauffeur termine actuellement une course à proximité.").font(.system(size: 13.6, weight: .bold)).foregroundColor(.white)
                    Text("Il se dirigera ensuite vers vous\(wait > 0 ? ", dans environ \(max(1, Int((wait / 60).rounded()))) minutes" : "").").font(.system(size: 13.6)).foregroundColor(slate)
                }
                .padding(12).frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 12).fill(Color(sd: 0xFFFFFF, alpha: 0.08))).padding(.bottom, 12)
            } else {
                let unread = model.unread
                Button(action: onChat) {
                    HStack(spacing: 8) {
                        Image(systemName: "message").font(.system(size: 16))
                        Text(unread > 1 ? "\(unread) nouveaux messages" : (unread == 1 ? "Nouveau message" : "Message au conducteur"))
                            .font(.system(size: 15.2, weight: unread > 0 ? .bold : .semibold))
                    }
                    .foregroundColor(unread > 0 ? Color(sd: 0x000000) : .white).frame(maxWidth: .infinity, minHeight: 44)
                    .background(RoundedRectangle(cornerRadius: 12).fill(unread > 0 ? WebTheme.accent : Color.white.opacity(0.06)))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(unread > 0 ? Color.clear : Color.white.opacity(0.12), lineWidth: 1))
                }.buttonStyle(TapStyle()).padding(.bottom, 12)
            }
            HStack {
                WebDotBadge(text: badge(status, hasLive: hasLive, minutes: minutes, approx: approx), color: status == "in_progress" ? WebTheme.accent : accentIcon)
                Spacer()
                if hasLive { Text("\(kmLabel(live.d("distanceMeters"))) \(toDestination ? "restants" : "de distance")").font(.system(size: 12)).foregroundColor(slate) }
            }
            if hasLive {
                HStack {
                    Text(routeQuality(live)).font(.system(size: 12)).foregroundColor(live.b("approximate") ? Theme.warning : Theme.text)
                    Spacer()
                    Text("\(toDestination ? "Arrivée à destination" : "Chauffeur là") vers \(clockIn(live.d("durationSeconds")))").font(.system(size: 12, weight: .bold)).foregroundColor(.white)
                }.padding(.vertical, 8)
                let total = max(1, ride.o("route").d("distanceMeters"))
                let pct = min(96, max(4, toDestination ? 100 - live.d("distanceMeters") / total * 100 : 100 - min(100, live.d("distanceMeters") / 3000 * 100)))
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color(sd: 0x2F2F33))
                        Capsule().fill(LinearGradient(colors: [Color(sd: 0x1A1A1D), Color(sd: 0xFFFFFF)], startPoint: .leading, endPoint: .trailing))
                            .frame(width: geo.size.width * CGFloat(pct / 100))
                            .animation(.easeInOut(duration: 0.9), value: pct)
                    }
                }.frame(height: 4).padding(.bottom, 14)
            } else { Spacer().frame(height: 12) }
            if (status == "accepted" || status == "arrived") && !ride.s("pin").isEmpty {
                Button {
                    UIPasteboard.general.string = ride.s("pin"); copied = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { copied = false }
                } label: {
                    HStack {
                        Image(systemName: "checkmark.shield").foregroundColor(Color(sd: 0xFFFFFF))
                        Text(copied ? "Code copié" : "Votre code PIN").font(.system(size: 13.6, weight: .semibold)).foregroundColor(.white)
                        Spacer()
                        Text(ride.s("pin")).font(.system(size: 20.8, weight: .heavy)).tracking(5).foregroundColor(accentIcon)
                        Image(systemName: "doc.on.doc").font(.system(size: 13)).foregroundColor(accentIcon)
                    }
                    .padding(.horizontal, 16).padding(.vertical, 12)
                    .background(RoundedRectangle(cornerRadius: 12).fill(Color(sd: 0xFFFFFF, alpha: 0.10)))
                }.buttonStyle(TapStyle()).padding(.bottom, 16)
            }
            Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1)
            VStack(alignment: .leading, spacing: 8) {
                address("circle", ride.o("pickup").s("address"))
                address("mappin.and.ellipse", ride.o("dropoff").s("address"))
                HStack {
                    Text("Course").foregroundColor(slate)
                    Spacer()
                    Text("\(kmLabel(ride.o("route").d("distanceMeters"))) · \(ride.o("route").b("approximate") ? "~" : "")\(durationShort(ride.o("route").d("durationSeconds"))) de trajet").foregroundColor(.white)
                }.font(.system(size: 13.6)).padding(.top, 8)
                HStack {
                    Text("Tarif (\(paymentLabel(ride.o("payment").s("method"))))").foregroundColor(slate)
                    Spacer()
                    Text(euro(ride.o("fare").d("total"))).fontWeight(.bold).foregroundColor(.white)
                }.font(.system(size: 13.6))
            }.padding(.top, 12)
            if status == "arrived" {
                Text("Une annulation maintenant entraîne des frais d’annulation tardive de 3,00 €").font(.system(size: 12)).foregroundColor(slate)
                    .multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.top, 12)
            }
        }
    }

    private func badge(_ status: String, hasLive: Bool, minutes: Int, approx: String) -> String {
        switch status {
        case "queued": return "Chauffeur réservé · fin de la course précédente"
        case "accepted": return hasLive ? "Chauffeur à \(approx)\(minutes) min" : "Chauffeur en route"
        case "arrived": return "Votre chauffeur est là"
        case "in_progress": return hasLive ? "\(approx)\(minutes) min jusqu’à destination" : "En route vers la destination"
        default: return ""
        }
    }

    private func open(_ url: String) { if let u = URL(string: url) { UIApplication.shared.open(u) } }

    private func small(_ icon: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) { Image(systemName: icon).font(.system(size: 13)); Text(label).font(.system(size: 13, weight: .semibold)) }
                .foregroundColor(.white).padding(.horizontal, 12).frame(height: 36)
                .background(RoundedRectangle(cornerRadius: 12).fill(Color.white.opacity(0.06)))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.12), lineWidth: 1))
        }.buttonStyle(TapStyle())
    }

    private func address(_ icon: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: icon).font(.system(size: 12)).foregroundColor(WebTheme.accent).padding(.top, 3)
            Text(text).font(.system(size: 13.6)).foregroundColor(slate).lineLimit(1)
        }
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
