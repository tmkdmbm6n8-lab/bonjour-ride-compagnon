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
    @ObservedObject var location = NativeLocation.shared

    func makeUIView(context: Context) -> MapView {
        let center = NativeLocation.shared.last?.coordinate ?? CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521)
        let options = MapInitOptions(cameraOptions: CameraOptions(center: center, zoom: 15.2), styleURI: .dark)
        let map = MapView(frame: .zero, mapInitOptions: options)
        map.ornaments.options.scaleBar.visibility = .hidden
        map.ornaments.options.compass.visibility = .hidden

        if isClient {
            // Affiché sur la partie client / passager
            map.ornaments.options.logo.position = .bottomLeft
            map.ornaments.options.logo.margins = CGPoint(x: 14, y: 14)
            map.ornaments.options.attributionButton.position = .bottomRight
            map.ornaments.options.attributionButton.margins = CGPoint(x: 14, y: 14)
        } else {
            // Masqué côté chauffeur (déporté hors écran pour éviter toute erreur de compilation @_spi)
            map.ornaments.options.logo.margins = CGPoint(x: -9999, y: -9999)
            map.ornaments.options.attributionButton.margins = CGPoint(x: -9999, y: -9999)
        }

        map.location.options.puckBearingEnabled = true
        context.coordinator.manager = map.annotations.makePointAnnotationManager()
        Self.applyPuck(map, online: online)
        context.coordinator.online = online
        return map
    }

    func updateUIView(_ map: MapView, context: Context) {
        let c = context.coordinator
        if c.online != online {
            Self.applyPuck(map, online: online); c.online = online
            if let here = location.last?.coordinate, pins.isEmpty {
                let target = CameraOptions(center: here, zoom: online ? CGFloat(16) : CGFloat(13), bearing: 0, pitch: 0)
                let seconds: TimeInterval = online ? 1.4 : 0.65
                _ = map.camera.ease(to: target, duration: seconds, curve: .easeInOut, completion: nil)
            }
        }
        let here = location.last?.coordinate
        if pins.isEmpty {
            c.manager?.annotations = []
            if follow, !c.centered, let here = here {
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

    final class Coordinator {
        var manager: PointAnnotationManager?
        var centered = false
        var pinKey = ""
        var online = false
    }

    private static func applyPuck(_ map: MapView, online: Bool) {
        let image = online ? arrowImage() : personImage()
        // Hors ligne : la silhouette reste toujours droite (aucune rotation selon le cap).
        map.location.options.puckBearingEnabled = online
        map.location.options.puckType = .puck2D(Puck2DConfiguration(topImage: image, bearingImage: online ? image : nil, scale: .constant(1.0)))
    }

    private static let goldUI = UIColor(red: 245 / 255, green: 184 / 255, blue: 0, alpha: 1)

    /// Flèche dorée (chauffeur en ligne).
    private static func arrowImage() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 36, height: 36)).image { _ in
            let path = UIBezierPath()
            path.move(to: CGPoint(x: 18, y: 3)); path.addLine(to: CGPoint(x: 31, y: 32))
            path.addLine(to: CGPoint(x: 18, y: 24)); path.addLine(to: CGPoint(x: 5, y: 32)); path.close()
            goldUI.setFill(); path.fill()
            UIColor(red: 8 / 255, green: 9 / 255, blue: 12 / 255, alpha: 1).setStroke()
            path.lineWidth = 2.5; path.lineJoinStyle = .round; path.stroke()
        }
    }

    /// Pastille ronde avec silhouette (hors ligne / passager).
    private static func personImage() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 44, height: 44)).image { _ in
            let ring = UIBezierPath(ovalIn: CGRect(x: 3, y: 3, width: 38, height: 38))
            UIColor(red: 14 / 255, green: 17 / 255, blue: 23 / 255, alpha: 1).setFill(); ring.fill()
            goldUI.setStroke(); ring.lineWidth = 3; ring.stroke()
            goldUI.setFill()
            UIBezierPath(ovalIn: CGRect(x: 17, y: 12, width: 10, height: 10)).fill()
            UIBezierPath(roundedRect: CGRect(x: 13, y: 23, width: 18, height: 9), cornerRadius: 4.5).fill()
        }
    }

    private static func pinImage(_ tint: UIColor) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 34, height: 34)).image { _ in
            let dot = UIBezierPath(ovalIn: CGRect(x: 4, y: 4, width: 26, height: 26))
            tint.setFill(); dot.fill()
            UIColor.white.setStroke(); dot.lineWidth = 3; dot.stroke()
        }
    }
}

// MARK: - Fenêtres du site (même habillage)

private let modalBg = Color(red: 16 / 255, green: 19 / 255, blue: 27 / 255)
private let modalField = Color(red: 19 / 255, green: 23 / 255, blue: 34 / 255)
private let modalLabel = Color(red: 190 / 255, green: 200 / 255, blue: 216 / 255)
private let goldRing = Color(red: 226 / 255, green: 183 / 255, blue: 75 / 255)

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
        ZStack {
            Color.black.opacity(0.62).ignoresSafeArea().onTapGesture(perform: onClose)
            VStack(spacing: 0) {
                HStack {
                    Text(title).font(.system(size: 24, weight: .bold)).foregroundColor(.white)
                    Spacer()
                    Button(action: onClose) {
                        Image(systemName: "xmark").font(.system(size: 17, weight: .medium)).foregroundColor(Color(red: 1, green: 0.95, blue: 0.85))
                            .frame(width: 44, height: 44).overlay(Circle().stroke(goldRing.opacity(0.45), lineWidth: 1.2))
                    }
                }.padding(.horizontal, 20).padding(.vertical, 16)
                Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1)
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) { content }.padding(20)
                        .background(GeometryReader { Color.clear.preference(key: ModalHeightKey.self, value: $0.size.height) })
                }
                .frame(height: min(max(contentHeight, 60), UIScreen.main.bounds.height * 0.72))
                .onPreferenceChange(ModalHeightKey.self) { contentHeight = $0 }
            }
            .background(modalBg)
            .clipShape(RoundedRectangle(cornerRadius: 26))
            .overlay(RoundedRectangle(cornerRadius: 26).stroke(goldRing.opacity(0.28), lineWidth: 1.2))
            .padding(.horizontal, 14)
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
            .background(outlined ? Color.clear : (enabled ? Theme.gold : Color(white: 0.06)))
            .overlay(Capsule().stroke(outlined ? Color.white.opacity(0.18) : Color.clear, lineWidth: 1.2))
            .clipShape(Capsule())
            .opacity(configuration.isPressed ? 0.8 : 1)
    }
}

/// « Vos idées » et « Signaler un problème » (POST /drivers/me/feedback).
struct FeedbackModal: View {
    let kind: String // "idea" | "report"
    let onClose: () -> Void
    @State private var message = ""
    @State private var sending = false
    @State private var error = ""
    @State private var sent = false

    var body: some View {
        WebModal(title: kind == "idea" ? "Vos idées" : "Signaler un problème", onClose: onClose) {
            Text(kind == "idea" ? "Votre idée" : "Décrivez le problème").font(.system(size: 20, weight: .semibold)).foregroundColor(modalLabel)
            TextEditor(text: $message)
                .frame(height: 150).padding(8).foregroundColor(.white)
                .background(modalField).clipShape(RoundedRectangle(cornerRadius: 18))
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.14), lineWidth: 1.5))
            if !error.isEmpty { Text(error).foregroundColor(Theme.danger).font(.system(size: 14)) }
            if sent { Text(kind == "idea" ? "Idée envoyée" : "Signalement envoyé").foregroundColor(Theme.ok) }
            Button(action: send) { Text(sending ? "Envoi…" : "Envoyer") }
                .buttonStyle(ModalPill(enabled: !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !sending))
                .disabled(sending || message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .onAppear { UITextView.appearance().backgroundColor = .clear }
    }

    private func send() {
        sending = true; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/drivers/me/feedback", body: ["kind": kind, "message": message.trimmingCharacters(in: .whitespacesAndNewlines)])
                sent = true
                try? await Task.sleep(nanoseconds: 700_000_000)
                onClose()
            } catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

/// « Assistance Chauffeur & FAQ » : fenêtre compacte en bas d'écran, tout est visible sans défiler (comme le site).
struct FaqModal: View {
    let onClose: () -> Void
    let onSupport: () -> Void
    private let items: [(String, String)] = [
        ("Comment fonctionne l'attribution des courses ?", "Les courses sont proposées en priorité aux chauffeurs les plus proches du point de prise en charge avec un temps d'acceptation dédié."),
        ("Puis-je refuser les paiements en espèces ?", "Oui, utilisez le bouton Billet en haut à droite pour désactiver ou réactiver les courses en espèces à tout moment."),
        ("Où trouver ma feuille de route ?", "Dès qu'une course est acceptée, le bouton \"Feuille de route\" s'affiche directement sur votre écran de navigation pour justification légale immédiate."),
        ("Quand sont versés mes gains ?", "Les virements automatiques sont émis chaque lundi à minuit directement sur votre compte bancaire."),
    ]
    private let answer = Color(red: 150 / 255, green: 160 / 255, blue: 180 / 255)

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.opacity(0.62).ignoresSafeArea().onTapGesture(perform: onClose)
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 12) {
                    Text("Assistance Chauffeur & FAQ").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                        .lineLimit(1).minimumScaleFactor(0.75)
                    Spacer(minLength: 0)
                    Button(action: onClose) {
                        Image(systemName: "xmark").font(.system(size: 16, weight: .medium)).foregroundColor(Color(red: 1, green: 0.95, blue: 0.85))
                            .frame(width: 44, height: 44).overlay(Circle().stroke(goldRing.opacity(0.45), lineWidth: 1.2))
                    }
                }
                .padding(.bottom, 2)
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    VStack(alignment: .leading, spacing: 5) {
                        Text(item.0).font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(item.1).font(.system(size: 14)).foregroundColor(answer).lineSpacing(2.5)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.horizontal, 14).padding(.vertical, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(red: 23 / 255, green: 26 / 255, blue: 34 / 255))
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                    .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.white.opacity(0.08), lineWidth: 1))
                }
                HStack(spacing: 10) {
                    Button(action: onSupport) {
                        Text("Contacter le support").font(.system(size: 16, weight: .semibold)).foregroundColor(.white)
                            .lineLimit(1).minimumScaleFactor(0.8)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .overlay(Capsule().stroke(Color.white.opacity(0.18), lineWidth: 1.2))
                    }
                    Button(action: onClose) {
                        Text("Compris").font(.system(size: 16, weight: .semibold)).foregroundColor(.white)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(Color(red: 0.04, green: 0.04, blue: 0.05)).clipShape(Capsule())
                    }
                }
                .padding(.top, 6)
            }
            .padding(.horizontal, 16).padding(.top, 18).padding(.bottom, 18)
            .background(modalBg)
            .clipShape(RoundedRectangle(cornerRadius: 26))
            .overlay(RoundedRectangle(cornerRadius: 26).stroke(goldRing.opacity(0.28), lineWidth: 1.2))
            .padding(.horizontal, 6).padding(.bottom, 6)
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
    @State private var picking = false
    @State private var editing: String?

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
        WebModal(title: "Mode Destination", onClose: onClose) {
            if status == nil {
                Text(error.isEmpty ? "Chargement des activations…" : error).foregroundColor(error.isEmpty ? modalLabel : Theme.danger)
            } else {
                Text("\(remaining) / 2 activations restantes aujourd’hui").font(.system(size: 20)).foregroundColor(Color(red: 130 / 255, green: 145 / 255, blue: 175 / 255))
                HStack(alignment: .top, spacing: 6) {
                    ForEach(shortcuts, id: \.id) { s in
                        let selected = s.place != nil && (isActive ? status?.o("target").s("address") : target?.address) == s.place?.address
                        VStack(spacing: 6) {
                            Image(systemName: s.icon).font(.system(size: 20)).foregroundColor(selected ? Theme.gold : Color(white: 0.85))
                                .frame(width: 58, height: 58)
                                .background(selected ? Theme.gold.opacity(0.12) : Color(red: 24 / 255, green: 28 / 255, blue: 36 / 255))
                                .clipShape(RoundedRectangle(cornerRadius: 16))
                                .overlay(RoundedRectangle(cornerRadius: 16).stroke(selected ? Theme.gold : Color.white.opacity(0.12), lineWidth: 1.4))
                            Text(s.label).font(.system(size: 13.5)).foregroundColor(Color(white: 0.85)).lineLimit(1).minimumScaleFactor(0.7)
                        }
                        .frame(maxWidth: .infinity)
                        .contentShape(Rectangle())
                        .onTapGesture { use(s) }
                        .onLongPressGesture(minimumDuration: 0.5) { if s.id == "home" || s.id == "favorite" { editing = s.id; picking = true } }
                    }
                }
                Text("Appui long sur Maison ou Favori pour modifier l’adresse.").font(.system(size: 18)).foregroundColor(Color(red: 130 / 255, green: 145 / 255, blue: 175 / 255))
                if isActive {
                    Text("Destination active").font(.system(size: 17, weight: .bold)).foregroundColor(.white)
                    Text(status?.o("target").s("address") ?? "").foregroundColor(modalLabel)
                    Button { change("deactivate") } label: { Text("Désactiver") }.buttonStyle(ModalPill(outlined: true)).disabled(busy)
                } else if remaining > 0 {
                    Button { editing = nil; picking = true } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "pin").foregroundColor(Color(white: 0.6))
                            Text(target?.address ?? "Rechercher une adresse").font(.system(size: 20)).foregroundColor(target == nil ? Color(white: 0.55) : .white).lineLimit(1)
                            Spacer()
                        }
                        .padding(.horizontal, 18).frame(minHeight: 62).background(modalField)
                        .clipShape(RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Color.white.opacity(0.14), lineWidth: 1.5))
                    }
                    Button { change("activate") } label: { Text("Activer") }
                        .buttonStyle(ModalPill(enabled: target != nil && !busy)).disabled(target == nil || busy)
                }
                if !error.isEmpty { Text(error).foregroundColor(Theme.danger).font(.system(size: 14)) }
            }
        }
        .sheet(isPresented: $picking) {
            PlaceSearchView(title: editing == nil ? "Ma destination" : "Adresse") { p in
                let address = p.address.isEmpty ? p.name : p.address
                if let id = editing {
                    UserDefaults.standard.set(["address": address, "lat": p.lat, "lng": p.lng], forKey: storeKey + id)
                    editing = nil
                } else {
                    target = Place(["name": address, "address": address, "lat": p.lat, "lng": p.lng])
                }
            }
        }
        .onAppear(perform: load)
    }

    private func use(_ s: Shortcut) {
        error = ""
        guard let p = s.place else { editing = s.id; picking = true; return }
        if isActive { error = "Désactivez d’abord la destination en cours." }
        else if remaining <= 0 { error = "Vous avez utilisé vos deux activations du jour." }
        else { target = p }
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
                if action == "deactivate" { target = nil }
                onChanged()
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

// MARK: - Accueil chauffeur (hors course)

struct DriverIdleView: View {
    @EnvironmentObject var model: DriverModel
    @State private var modal: String?
    @State private var showLast = false
    @State private var goldActive = false
    @State private var supportOpen = false
    @State private var statusOpen = false

    private var petActive: Bool {
        let classes = (model.driver["acceptsClasses"] as? [String]) ?? []
        return model.driver.s("vehicleClass") == "pet" || classes.contains("pet")
    }
    private var cashActive: Bool { (model.driver.o("tripPrefs")["acceptCash"] as? Bool) ?? true }
    private var destinationActive: Bool { model.driver.o("destination").b("active") }
    /// Taille commune des petits boutons ronds (haut et bas de l'accueil).
    static let small: CGFloat = 36

    var body: some View {
        ZStack {
            MapPane(pins: [], follow: true, online: model.online, isClient: false).ignoresSafeArea()
            VStack(spacing: 0) { topCard; Spacer() }
            VStack(spacing: 0) {
                Spacer()
                HStack(alignment: .bottom) {
                    VStack(spacing: 14) {
                        bulbButton
                        round("exclamationmark.triangle", tint: Theme.gold, ring: Theme.gold.opacity(0.7)) { modal = "report" }
                        Button { modal = "sos" } label: {
                            Text("SOS").font(.system(size: 11, weight: .heavy)).foregroundColor(Color(red: 1, green: 0.5, blue: 0.6))
                                .frame(width: Self.small, height: Self.small).background(Color(red: 0.16, green: 0.05, blue: 0.08).opacity(0.9)).clipShape(Circle())
                                .overlay(Circle().stroke(Color(red: 0.8, green: 0.2, blue: 0.3).opacity(0.7), lineWidth: 1.6))
                                .frame(width: 44, height: 44).contentShape(Circle())
                        }
                    }
                    Spacer()
                    if !model.online { goButton }
                    Spacer()
                    round("questionmark.circle", tint: Color(white: 0.85), ring: Color.white.opacity(0.18)) { modal = "faq" }
                }
                .padding(.horizontal, 14).padding(.bottom, model.online ? 12 : 14)
                if model.online { onlineStrip.transition(.move(edge: .bottom)) }
            }
            .animation(.easeInOut(duration: 0.3), value: model.online)
            if !model.error.isEmpty {
                VStack { Spacer(); ErrorText(message: model.error).padding(10).background(Theme.card).cornerRadius(12).padding(.bottom, 150) }
            }
            overlayModal
        }
        .navigationBarHidden(true)
        .sheet(isPresented: $supportOpen) { NavigationView { SupportView() }.accentColor(Theme.gold) }
        .onAppear { loadGold(); statusOpen = false }
        .onChange(of: model.online) { _ in statusOpen = false }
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

    private func loadGold() {
        Task {
            if let res = try? await NativeAPI.shared.call("GET", "/drivers/me/gold") { goldActive = res.o("gold").b("active") }
        }
    }

    private func round(_ icon: String, tint: Color, ring: Color, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 16)).foregroundColor(tint)
                .frame(width: Self.small, height: Self.small).background(Color(red: 0.05, green: 0.06, blue: 0.09).opacity(0.92)).clipShape(Circle())
                .overlay(Circle().stroke(ring, lineWidth: 1.6))
                .frame(width: 44, height: 44).contentShape(Circle())
        }
    }

    private var bulbButton: some View {
        Button { modal = "idea" } label: {
            Image(systemName: "lightbulb.fill").font(.system(size: 16)).foregroundColor(.white)
                .frame(width: Self.small, height: Self.small).background(Color(red: 0.05, green: 0.06, blue: 0.09).opacity(0.92)).clipShape(Circle())
                .overlay(Circle().stroke(Color.white.opacity(0.9), lineWidth: 1.6))
                .shadow(color: Color.white.opacity(0.65), radius: 7)
                .frame(width: 44, height: 44).contentShape(Circle())
        }
    }

    private func islandButton(_ icon: String, active: Bool, busy: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 16, weight: .regular))
                .foregroundColor(active ? .white : Color(white: 0.7))
                .frame(width: Self.small, height: Self.small)
                .background(active ? Color.white.opacity(0.16) : Color.white.opacity(0.08))
                .clipShape(Circle())
                .overlay(Circle().stroke(active ? Color.white : Color.white.opacity(0.1), lineWidth: 1.6))
                .shadow(color: active ? Color.white.opacity(0.65) : .clear, radius: 7)
                .opacity(busy ? 0.6 : 1)
        }.disabled(busy)
    }

    private var topCard: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                StrasDriveLogo().frame(width: 34, height: 34)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 6) {
                        Text("StrasDrive").font(.system(size: 17, weight: .bold)).foregroundColor(.white)
                        if goldActive {
                            Text("Gold").font(.system(size: 12, weight: .semibold)).foregroundColor(Theme.gold)
                                .padding(.horizontal, 6).padding(.vertical, 1).overlay(RoundedRectangle(cornerRadius: 5).stroke(Theme.gold.opacity(0.7), lineWidth: 1))
                        }
                    }
                    HStack(spacing: 5) {
                        Circle().fill(model.online ? Theme.gold : Color(white: 0.45)).frame(width: 7, height: 7)
                            .shadow(color: model.online ? Theme.gold.opacity(0.95) : .clear, radius: 3)
                            .shadow(color: model.online ? Theme.gold.opacity(0.6) : .clear, radius: 7)
                        Text(model.online ? "EN LIGNE" : "HORS LIGNE").font(.system(size: 12, weight: .semibold)).tracking(0.8)
                            .foregroundColor(model.online ? Theme.gold : Color(white: 0.6))
                    }
                }
                Spacer()
                islandButton("pawprint", active: petActive, busy: model.toggling == "pet") { model.togglePet() }
                islandButton("banknote", active: cashActive, busy: model.toggling == "cash") { model.toggleCash() }
                islandButton("pin", active: destinationActive, busy: false) { modal = "destination" }
            }
            Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1)
            Button { withAnimation { showLast.toggle() } } label: {
                VStack(spacing: 1) {
                    Text(showLast ? "Dernière course" : "Aujourd'hui").font(.system(size: 15)).foregroundColor(Color(white: 0.7))
                    Text(euro(showLast ? model.lastRideEarnings : model.todayEarnings)).font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                }.frame(maxWidth: .infinity)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .background(Color(red: 17 / 255, green: 20 / 255, blue: 27 / 255).opacity(0.96))
        .clipShape(RoundedRectangle(cornerRadius: 28))
        .overlay(RoundedRectangle(cornerRadius: 28).stroke(Color.white.opacity(0.08), lineWidth: 1))
        .padding(.horizontal, 12).padding(.top, 8)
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
                    TimelineView(.animation) { tl in
                        let t = tl.date.timeIntervalSinceReferenceDate
                        ZStack {
                            ForEach(0..<2, id: \.self) { i in
                                let f = ringFrame(t, offset: i == 0 ? 0 : 4)
                                Capsule().stroke(Theme.gold, lineWidth: 2).frame(width: 92, height: 54)
                                    .scaleEffect(f.0).opacity(f.1)
                            }
                        }
                    }
                }
                Capsule().fill(Color(red: 0.1, green: 0.08, blue: 0.02).opacity(0.95)).frame(width: 92, height: 54)
                Capsule().stroke(Theme.gold.opacity(0.85), lineWidth: 1.6).frame(width: 92, height: 54)
                if model.busy { ProgressView() } else { Text("GO").font(.system(size: 22, weight: .bold)).tracking(1).foregroundColor(Theme.gold) }
            }
            .frame(width: 130, height: 90).offset(y: -8)
        }.disabled(model.busy)
    }

    private var stripColor: Color { Color(red: 12 / 255, green: 13 / 255, blue: 18 / 255) }

    private var onlineStrip: some View {
        let panelH = max(210, UIScreen.main.bounds.height * 0.5 - 150)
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
                            .rotationEffect(.degrees(statusOpen ? 180 : 0))
                        SonarRadar().frame(width: 30, height: 30)
                    }
                }
                .padding(.horizontal, 18).frame(minHeight: 64).frame(maxWidth: .infinity)
                .background(WaveSweep())
                .contentShape(Rectangle())
            }.buttonStyle(PlainButtonStyle())
            if statusOpen {
                VStack(spacing: 10) {
                    Circle().fill(Theme.gold).frame(width: 7, height: 7).padding(.top, 14)
                    Text("Prêt pour votre prochaine course").font(.system(size: 15, weight: .medium)).foregroundColor(.white)
                    Text("Vous recevrez les nouvelles demandes ici. Vos clients privés peuvent voir votre position approximative tant que vous êtes en ligne.")
                        .font(.system(size: 12)).foregroundColor(Color(red: 148 / 255, green: 163 / 255, blue: 184 / 255))
                        .multilineTextAlignment(.center).frame(maxWidth: 320)
                    Spacer(minLength: 4)
                    Button { model.setOnline(false) } label: { PowerOrbit() }.disabled(model.busy)
                    Spacer(minLength: 8)
                }
                .padding(.horizontal, 20)
                .frame(maxWidth: .infinity).frame(height: panelH)
                .transition(.opacity)
            }
        }
        .background(stripColor)
        .gesture(DragGesture(minimumDistance: 20).onEnded { v in
            if v.translation.height < -45, !statusOpen { toggleStatus() }
            else if v.translation.height > 45, statusOpen { toggleStatus() }
        })
    }

    private func toggleStatus() {
        withAnimation(.timingCurve(0.22, 0.61, 0.36, 1, duration: 0.45)) { statusOpen.toggle() }
    }
}

// MARK: - Animations de l'état « en ligne » (identiques au site)

/// Radar : 3 cercles, croix, balayage tournant (1 tour / 4 s), jaune #ffd329.
struct SonarRadar: View {
    private let c = Color(red: 1, green: 211 / 255, blue: 41 / 255)
    var body: some View {
        TimelineView(.animation) { tl in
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
    var body: some View {
        GeometryReader { geo in
            TimelineView(.animation) { tl in
                let phase = tl.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 4) / 4
                let active = phase > 0.68
                let p = active ? (phase - 0.68) / 0.32 : 0
                let x = (0.45 - 1.45 * p) * geo.size.width
                LinearGradient(colors: [.clear, Color(red: 1, green: 0.83, blue: 0.16).opacity(0.16), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: geo.size.width * 0.6)
                    .offset(x: x)
                    .opacity(active ? 1 - p * 0.6 : 0)
            }
        }.clipped()
    }
}

/// Bouton rouge d'arrêt avec anneau orbital (arcs haut/bas, -60° ↔ 120°, 8 s).
struct PowerOrbit: View {
    private let red = Color(red: 248 / 255, green: 113 / 255, blue: 113 / 255)
    var body: some View {
        ZStack {
            Circle().fill(LinearGradient(colors: [Color(red: 42 / 255, green: 11 / 255, blue: 14 / 255), Color(red: 24 / 255, green: 5 / 255, blue: 7 / 255)], startPoint: .top, endPoint: .bottom))
                .frame(width: 72, height: 72)
            Circle().stroke(red.opacity(0.45), lineWidth: 1.5).frame(width: 72, height: 72)
            Image(systemName: "power").font(.system(size: 30, weight: .medium)).foregroundColor(red)
            TimelineView(.animation) { tl in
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
            ctx.fill(tile, with: .linearGradient(Gradient(colors: [Color(hex: 0x292524), Color(hex: 0x0C0A09)]),
                                                 startPoint: CGPoint(x: 8, y: 2), endPoint: CGPoint(x: 40, y: 46)))
            ctx.stroke(Path(roundedRect: CGRect(x: 0.5, y: 0.5, width: 47, height: 47), cornerRadius: 13.5, style: .continuous),
                       with: .color(Color(hex: 0xFAFAF9).opacity(0.08)), lineWidth: 1)
            ctx.stroke(Self.road, with: .linearGradient(Gradient(colors: [Color(hex: 0xFAFAF9), Color(hex: 0xE7E5E4)]),
                                                        startPoint: CGPoint(x: 14, y: 8), endPoint: CGPoint(x: 34, y: 40)),
                       style: StrokeStyle(lineWidth: 8, lineCap: .round, lineJoin: .round))
            ctx.stroke(Self.centre, with: .color(Color(hex: 0x44403C)),
                       style: StrokeStyle(lineWidth: 1.2, lineCap: .round, dash: [2.2, 2.4]))
            let c = CGPoint(x: 22.96, y: 35.91)
            ctx.fill(Path(ellipseIn: CGRect(x: c.x - 6, y: c.y - 6, width: 12, height: 12)),
                     with: .radialGradient(Gradient(colors: [Color(hex: 0xEAB308).opacity(0.35), Color(hex: 0xEAB308).opacity(0)]),
                                           center: c, startRadius: 0, endRadius: 6))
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

// MARK: - Carte de l'offre de course

/// Carte de l'offre : même style sombre Mapbox, même ligne GPS dorée (#d4af37) que l'app.
struct OfferRouteMap: UIViewRepresentable {
    let offer: JSON

    private var pickup: CLLocationCoordinate2D? { Self.coord(offer.o("pickup")) }
    private var dropoff: CLLocationCoordinate2D? { Self.coord(offer.o("dropoff")) }

    private static func coord(_ p: JSON) -> CLLocationCoordinate2D? {
        guard p["lat"] != nil, p["lng"] != nil, !(p["lat"] is NSNull), !(p["lng"] is NSNull) else { return nil }
        let c = CLLocationCoordinate2D(latitude: p.d("lat"), longitude: p.d("lng"))
        return CLLocationCoordinate2DIsValid(c) && !(c.latitude == 0 && c.longitude == 0) ? c : nil
    }

    /// Géométrie GeoJSON du trajet ([[lng, lat], …]) envoyée avec l'offre ; sinon ligne droite.
    private var line: [CLLocationCoordinate2D] {
        let raw = (offer["routeGeometry"] as? [Any]) ?? []
        let pts: [CLLocationCoordinate2D] = raw.compactMap { item in
            guard let pair = item as? [Any], pair.count >= 2,
                  let lng = (pair[0] as? NSNumber)?.doubleValue, let lat = (pair[1] as? NSNumber)?.doubleValue else { return nil }
            return CLLocationCoordinate2D(latitude: lat, longitude: lng)
        }
        if pts.count >= 2 { return pts }
        if let a = pickup, let b = dropoff { return [a, b] }
        return []
    }

    func makeUIView(context: Context) -> MapView {
        let center = pickup ?? NativeLocation.shared.last?.coordinate ?? CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521)
        let map = MapView(frame: .zero, mapInitOptions: MapInitOptions(cameraOptions: CameraOptions(center: center, zoom: 13), styleURI: .dark))
        map.ornaments.options.scaleBar.visibility = .hidden
        map.ornaments.options.compass.visibility = .hidden
        map.ornaments.options.logo.position = .bottomLeft
        map.ornaments.options.logo.margins = CGPoint(x: 8, y: 6)
        map.ornaments.options.attributionButton.position = .bottomRight
        map.ornaments.options.attributionButton.margins = CGPoint(x: 6, y: 4)
        map.gestures.options.panEnabled = false
        map.gestures.options.pinchEnabled = false
        map.gestures.options.rotateEnabled = false
        map.gestures.options.pitchEnabled = false
        map.gestures.options.doubleTapToZoomInEnabled = false
        map.gestures.options.doubleTouchToZoomOutEnabled = false
        map.gestures.options.quickZoomEnabled = false
        context.coordinator.lines = map.annotations.makePolylineAnnotationManager()
        context.coordinator.points = map.annotations.makePointAnnotationManager()
        return map
    }

    func updateUIView(_ map: MapView, context: Context) {
        let c = context.coordinator
        let key = offer.s("rideId")
        guard key != c.key else { return }
        c.key = key
        let route = line
        if route.count >= 2 {
            var outline = PolylineAnnotation(lineCoordinates: route)
            outline.lineColor = StyleColor(UIColor.black.withAlphaComponent(0.45))
            outline.lineWidth = 8
            outline.lineJoin = .round
            var gold = PolylineAnnotation(lineCoordinates: route)
            gold.lineColor = StyleColor(UIColor(red: 212 / 255, green: 175 / 255, blue: 55 / 255, alpha: 1))
            gold.lineWidth = 5
            gold.lineJoin = .round
            c.lines?.annotations = [outline, gold]
        } else {
            c.lines?.annotations = []
        }
        var marks: [PointAnnotation] = []
        if let b = dropoff ?? route.last {
            var a = PointAnnotation(coordinate: b)
            a.image = .init(image: Self.destinationImage(), name: "offer-dropoff")
            marks.append(a)
        }
        if let p = pickup ?? route.first {
            var a = PointAnnotation(coordinate: p)
            a.image = .init(image: Self.pickupImage(), name: "offer-pickup")
            marks.append(a)
        }
        c.points?.annotations = marks
        var all = route
        if let p = pickup { all.append(p) }
        if let d = dropoff { all.append(d) }
        guard !all.isEmpty else { return }
        DispatchQueue.main.async { Self.fit(map, all) }
    }

    /// Cadre la caméra pour voir départ, arrivée et tout le trajet.
    private static func fit(_ map: MapView, _ coords: [CLLocationCoordinate2D]) {
        let lats = coords.map { $0.latitude }, lngs = coords.map { $0.longitude }
        let minLat = lats.min()!, maxLat = lats.max()!, minLng = lngs.min()!, maxLng = lngs.max()!
        let center = CLLocationCoordinate2D(latitude: (minLat + maxLat) / 2, longitude: (minLng + maxLng) / 2)
        let size = map.bounds.size.width > 10 ? map.bounds.size : CGSize(width: 340, height: 300)
        let pad: Double = 44
        let w = max(60, Double(size.width) - pad * 2), h = max(60, Double(size.height) - pad * 2)
        let cosLat = max(0.2, cos(center.latitude * .pi / 180))
        let spanLng = max(maxLng - minLng, 0.002)
        let spanLat = max((maxLat - minLat) / cosLat, 0.002)
        // 512 points = 360° au zoom 0 (tuiles Mapbox).
        let zLng = log2(w * 360 / (512 * spanLng))
        let zLat = log2(h * 360 / (512 * spanLat))
        let zoom = max(3, min(16.5, min(zLng, zLat)))
        map.mapboxMap.setCamera(to: CameraOptions(center: center, zoom: CGFloat(zoom), bearing: 0, pitch: 0))
    }

    /// Bonhomme (prise en charge) : rond vert, silhouette sombre.
    private static func pickupImage() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 40, height: 40)).image { _ in
            let ring = UIBezierPath(ovalIn: CGRect(x: 2, y: 2, width: 36, height: 36))
            UIColor(red: 46 / 255, green: 224 / 255, blue: 123 / 255, alpha: 1).setFill(); ring.fill()
            UIColor(red: 11 / 255, green: 13 / 255, blue: 19 / 255, alpha: 1).setStroke(); ring.lineWidth = 3; ring.stroke()
            UIColor(red: 11 / 255, green: 13 / 255, blue: 19 / 255, alpha: 1).setFill()
            UIBezierPath(ovalIn: CGRect(x: 15.5, y: 9, width: 9, height: 9)).fill()
            let body = UIBezierPath()
            body.move(to: CGPoint(x: 12, y: 30))
            body.addCurve(to: CGPoint(x: 28, y: 30), controlPoint1: CGPoint(x: 12, y: 18), controlPoint2: CGPoint(x: 28, y: 18))
            body.close(); body.fill()
        }
    }

    /// Point (arrivée) : rond sombre cerclé de blanc, centre blanc.
    private static func destinationImage() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 32, height: 32)).image { _ in
            let ring = UIBezierPath(ovalIn: CGRect(x: 3, y: 3, width: 26, height: 26))
            UIColor(red: 11 / 255, green: 13 / 255, blue: 19 / 255, alpha: 1).setFill(); ring.fill()
            UIColor.white.setStroke(); ring.lineWidth = 3; ring.stroke()
            UIColor.white.setFill()
            UIBezierPath(ovalIn: CGRect(x: 10.5, y: 10.5, width: 11, height: 11)).fill()
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator {
        var lines: PolylineAnnotationManager?
        var points: PointAnnotationManager?
        var key = ""
    }
}
